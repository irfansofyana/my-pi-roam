// Pure rules shared by the Kanban plugin's server, worker and page: reading a card's stage, finding unfinished
// blockers, detecting dependency cycles and normalising labels.

import {
	type Attachment,
	type BoardId,
	CARD_COMMENT_MAX,
	CARD_COMMENTS_MAX,
	type Card,
	type CardId,
	OLD_SESSIONS_MAX,
	type Stage,
	type Status,
	type TurnEnded,
} from "./contract.ts";

/** How long a working card may go without a progress line before a person is told it has gone quiet. */
export const QUIET_MS = 15 * 60_000;

/** A file's size in words a person reads. */
export function sizeWords(size: number): string {
	if (size < 1024) return `${size} B`;
	if (size < 1024 * 1024) return `${Math.round(size / 1024)} kB`;
	return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/** `files` of `card` as its agent is told of them: a line each, and how to open one. Nothing for none. */
export function filesSaid(board: BoardId, card: CardId, files: readonly Attachment[]): string {
	if (files.length === 0) return "";
	return [
		`Files (open each with the board's \`file\` tool: board ${board}, card ${card}):`,
		...files.map(
			(file) => `- ${file.name} (${file.type || "unknown type"}, ${sizeWords(file.size)}): file ${file.attachment}`,
		),
	].join("\n");
}

/**
 * A card's comments with `comment` added: its words cut to the card's own bound, and nothing added past its count —
 * the engine and the server both write comments and the schema is not checked on write.
 */
export function roomForComments(comments: Card["comments"], comment: Card["comments"][number]): Card["comments"] {
	if (comments.length >= CARD_COMMENTS_MAX) return [...comments];
	return [...comments, { ...comment, text: comment.text.slice(0, CARD_COMMENT_MAX) }];
}

/** The stage of column `id`, or `undefined` when the board has no such column. */
export function stageOf(statuses: readonly Status[], id: string): Stage | undefined {
	return statuses.find((status) => status.id === id)?.stage;
}

/** How long a session is at rest before its card says so: a message just sent takes a moment to start a run. */
export const REST_MS = 10_000;

/** What a session reports of itself, as the World holds it (`Things.factsOf`). */
export type SessionFacts = {
	readonly touchedAt: number;
	readonly attention: "failed" | "needs-you" | "none" | "working";
	readonly summary: unknown;
};

/** Whether `card` is one an agent should be running for: in work, with a session, and no job or problem before that. */
function agentExpected(card: Card, statuses: readonly Status[]): boolean {
	return (
		!card.archived &&
		card.job === null &&
		card.problem === null &&
		card.session !== null &&
		stageOf(statuses, card.status) === "working"
	);
}

/**
 * What `card.turnEnded` should be at `at`, its session as `facts` say; `facts` left out when the session reports nothing
 * (it is gone or archived), which tells nothing new. A run under way counts as working, whatever it waits for.
 */
export function turnEndedOf(
	card: Card,
	statuses: readonly Status[],
	facts: SessionFacts | undefined,
	at: number,
	restMs: number = REST_MS,
): TurnEnded | undefined {
	if (!agentExpected(card, statuses)) return undefined;
	if (facts === undefined) return card.turnEnded;
	if (facts.attention === "working") return undefined;
	const { reason, answeredAt } = (facts.summary ?? {}) as { readonly reason?: unknown; readonly answeredAt?: unknown };
	// `touchedAt` is the last message sent to it: after a long run, only its answer says when it came to rest.
	const answered = typeof answeredAt === "number" ? answeredAt : 0;
	const since = Math.max(facts.touchedAt, answered, card.progressAt ?? 0);
	if (at - since < restMs) return undefined;
	return {
		at: since as TurnEnded["at"],
		...(facts.attention === "failed"
			? { failed: typeof reason === "string" ? reason.slice(0, 200) : "unknown" }
			: {}),
	};
}

/** Whether a working card's agent ended its turn, or failed, without offering the card: nobody works on it now. */
export function hasStopped(card: Card, statuses: readonly Status[]): boolean {
	return card.turnEnded !== undefined && agentExpected(card, statuses);
}

/** Whether an agent is on `card` now, or being put on it. */
export function isRunning(card: Card, statuses: readonly Status[]): boolean {
	return (
		!card.archived &&
		card.problem === null &&
		stageOf(statuses, card.status) === "working" &&
		(card.job !== null || (card.session !== null && !hasStopped(card, statuses)))
	);
}

/**
 * `card` once its agent took a person's comment: at work again. One in Review, or landed as a pull request with its
 * worktree still there, is back in work, for its agent to offer again; one already in work forgets what held it up.
 * Any other card is answered as it is.
 */
export function wokenBy(card: Card, cards: readonly Card[], statuses: readonly Status[], at: Card["updatedAt"]): Card {
	if (card.archived || card.session === null || card.job !== null) return card;
	const awake = { problem: null, turnEnded: undefined, progressAt: at, updatedAt: at };
	if (comesBack(card, statuses)) {
		const working = statuses.find((status) => status.stage === "working");
		if (working === undefined) return card;
		return { ...card, ...awake, status: working.id, order: orderAtEnd(cards, working.id), progress: "" };
	}
	const held = card.problem !== null || card.turnEnded !== undefined;
	return held && stageOf(statuses, card.status) === "working" ? { ...card, ...awake } : card;
}

/** Whether a person's comment puts `card` back in work (see `wokenBy`). */
export function comesBack(card: Card, statuses: readonly Status[]): boolean {
	const stage = stageOf(statuses, card.status);
	return !card.archived && card.session !== null && (stage === "review" || (stage === "done" && card.worktree !== ""));
}

/**
 * Whether a working card's agent has gone quiet: it has one (a session, or a start under way) and its progress line has
 * not moved for `QUIET_MS`. A card nobody works on — stopped, or moved there by hand — is idle, never quiet.
 */
export function isQuiet(card: Card, statuses: readonly Status[], at: number): boolean {
	return (
		!card.archived &&
		card.problem === null &&
		(card.session !== null || card.job !== null) &&
		!hasStopped(card, statuses) &&
		stageOf(statuses, card.status) === "working" &&
		card.progressAt !== null &&
		at - card.progressAt > QUIET_MS
	);
}

/** Whether a working card has no agent on it: stopped, or moved there by hand. */
export function isIdle(card: Card, statuses: readonly Status[]): boolean {
	return (
		!card.archived &&
		card.worker === "agent" &&
		card.problem === null &&
		card.session === null &&
		card.job === null &&
		stageOf(statuses, card.status) === "working"
	);
}

/**
 * Whether `card` takes one of the board's places for agents at work: it is starting, or its agent is on it. One whose
 * agent ended its turn gives its place up, so the queue behind it moves on.
 */
export function holdsSlot(card: Card, statuses: readonly Status[]): boolean {
	return (
		!card.archived &&
		card.worker === "agent" &&
		(card.job?.kind === "start" ||
			(card.session !== null &&
				card.problem === null &&
				!hasStopped(card, statuses) &&
				stageOf(statuses, card.status) === "working"))
	);
}

/** Whether a card's column is in the Done stage. */
export function isDone(card: Card, statuses: readonly Status[]): boolean {
	return stageOf(statuses, card.status) === "done";
}

/** The cards that block `card` and are not Done yet. */
export function unfinishedBlockers(card: Card, cards: readonly Card[], statuses: readonly Status[]): Card[] {
	return card.blockedBy
		.map((id) => cards.find((each) => each.id === id))
		.filter((each): each is Card => each !== undefined && !isDone(each, statuses));
}

/** Whether the dependency graph `deps` contains a cycle. */
export function hasCycle(deps: ReadonlyMap<string, readonly string[]>): boolean {
	const visiting = new Set<string>();
	const done = new Set<string>();
	const visit = (id: string): boolean => {
		if (visiting.has(id)) return true;
		if (done.has(id)) return false;
		visiting.add(id);
		for (const next of deps.get(id) ?? []) if (visit(next)) return true;
		visiting.delete(id);
		done.add(id);
		return false;
	};
	for (const id of deps.keys()) if (visit(id)) return true;
	return false;
}

/** Dependency graph of `cards`, with `override` replacing one card's blockers. */
export function dependencyGraph(
	cards: readonly Card[],
	override?: { readonly card: string; readonly blockedBy: readonly string[] },
): Map<string, readonly string[]> {
	return new Map(cards.map((card) => [card.id, override?.card === card.id ? override.blockedBy : card.blockedBy]));
}

/** Labels trimmed, without blanks or duplicates, keeping the first spelling of each. */
export function cleanLabels(labels: readonly string[] | undefined): string[] {
	if (labels === undefined) return [];
	const seen = new Set<string>();
	const clean: string[] = [];
	for (const raw of labels) {
		const label = raw.trim();
		if (label === "" || seen.has(label)) continue;
		seen.add(label);
		clean.push(label);
	}
	return clean;
}

/** The next order value at the end of column `status` among `cards`, leaving room for inserts later. */
export function orderAtEnd(cards: readonly Card[], status: string): number {
	return (
		cards.filter((card) => card.status === status).reduce((highest, card) => Math.max(highest, card.order), 0) + 1024
	);
}

/** The sessions `card` has let go of once it lets go of the one it has too. */
export function letGo(card: Card): NonNullable<Card["oldSessions"]> {
	const old = card.oldSessions ?? [];
	return card.session === null || old.includes(card.session)
		? [...old]
		: [...old, card.session].slice(-OLD_SESSIONS_MAX);
}

/** Card number text for a list of cards: `#4, #7`. */
export function cardNumbers(cards: readonly Card[]): string {
	return cards.map((card) => `#${card.number}`).join(", ");
}

/** A board's live cards, grouped by what a steward would do about them. */
export type StewardNeeds = {
	readonly failed: readonly Card[];
	readonly stopped: readonly Card[];
	readonly quiet: readonly Card[];
	readonly review: readonly Card[];
};

/** What needs a steward on this board: failures, agents that stopped or went silent, work waiting to be landed. */
export function stewardNeeds(cards: readonly Card[], statuses: readonly Status[], at: number): StewardNeeds {
	const active = cards.filter((card) => !card.archived);
	return {
		failed: active.filter((card) => card.problem !== null),
		stopped: active.filter((card) => hasStopped(card, statuses)),
		quiet: active.filter((card) => isQuiet(card, statuses, at)),
		review: active.filter((card) => card.problem === null && stageOf(statuses, card.status) === "review"),
	};
}

/**
 * The steward's brief: what the board needs, in words an agent acts on. It names the card tools it holds and says what
 * each group wants, so a steward session can work the board without reading the plugin's source.
 */
export function stewardBrief(
	board: number | string,
	statuses: readonly Status[],
	cards: readonly Card[],
	at: number,
	agentsLand: boolean,
): string {
	const needs = stewardNeeds(cards, statuses, at);
	const lines: string[] = [`Board ${board} needs you.`];
	const say = (title: string, group: readonly Card[], hint: string) => {
		if (group.length === 0) return;
		lines.push("", `${title}: ${hint}`);
		for (const card of group) {
			lines.push(`- #${card.number} ${card.title} (${card.id})${card.problem === null ? "" : ` — ${card.problem}`}`);
		}
	};
	say("Failed", needs.failed, "read each with `card`, comment what you find, `start` it again or ask the person");
	say(
		"Stopped",
		needs.stopped,
		"the agent ended its turn without offering the card; read `card`, then `start` it again or say what the person must decide",
	);
	say("Quiet", needs.quiet, "a working card has not moved; `card` to read it, comment, then `block` or `finish` it");
	say(
		"To review",
		needs.review,
		agentsLand
			? "read `card` and the review request; `land` it or comment what to change"
			: "a person lands these; leave them where they are, and comment only what would help the person decide",
	);
	lines.push(
		"",
		`Use the board's tools: \`cards\`, \`card\`, \`start\`, ${agentsLand ? "`land`, " : ""}\`comment\`, \`move\`, \`ready\`, \`finish\`. Say what you did in one short message to the person; do nothing a person should decide.`,
	);
	return lines.join("\n");
}
