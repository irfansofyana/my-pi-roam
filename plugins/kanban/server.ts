// The Kanban plugin on the server: the board kind (`kanban.board`) over the Durable store. Board settings and
// statuses live on the board row; cards are rows with a revision. The kinds' ticks decide who may call each method.

import {
	type Ctx,
	defineFacet,
	epochNow,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, serveRequestTypes, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import {
	ATTACHMENT_BYTES_MAX,
	ATTACHMENT_PART_CHARS,
	ATTACHMENTS_MAX,
	type Author,
	type BoardId,
	BoardKind,
	CARD_COMMENT_MAX,
	CARD_COMMENTS_MAX,
	CARD_DESCRIPTION_MAX,
	type Card,
	type CardChange,
	type ConfigChange,
	FIRST_CONFIG,
	FIRST_STATUSES,
	type NewCard,
	Review,
	type Status,
} from "./contract.ts";
import { serveEngine } from "./engine.ts";
import {
	cleanLabels,
	dependencyGraph,
	filesSaid,
	hasCycle,
	letGo,
	orderAtEnd,
	roomForComments,
	stageOf,
	unfinishedBlockers,
} from "./rules.ts";
import { KanbanStore, type Store, serveStore } from "./store.ts";
import { KanbanWork, serveWork } from "./work.ts";

/** A plain snapshot of `card`, safe to keep after its write commits. */
function copyCard(card: Card): Card {
	return {
		...card,
		labels: [...card.labels],
		blockedBy: [...card.blockedBy],
		author: { ...card.author },
		responsible: card.responsible === null ? null : { ...card.responsible },
		comments: card.comments.map((comment) => ({
			...comment,
			author: { ...comment.author },
			...(comment.files === undefined ? {} : { files: [...comment.files] }),
		})),
	};
}

function titleOf(raw: string): string {
	const title = raw.trim();
	if (title === "") throw invalid("args", "kanban: a card needs a title");
	return title;
}

function descriptionOf(raw: string): string {
	if (raw.length > CARD_DESCRIPTION_MAX) {
		throw invalid("args", `kanban: a description may have at most ${CARD_DESCRIPTION_MAX} characters`);
	}
	return raw;
}

function targetStatus(statuses: readonly Status[], asked: string | undefined): Status {
	if (asked !== undefined) {
		const found = statuses.find((status) => status.id === asked);
		if (found === undefined) throw invalid("args", `kanban: no column ${asked}`);
		return found;
	}
	const backlog = statuses.find((status) => status.stage === "backlog");
	if (backlog === undefined) throw invalid("args", "kanban: the board has no Backlog column");
	return backlog;
}

function cardOf(cards: readonly Card[], id: string): Card {
	const found = cards.find((card) => card.id === id);
	if (found === undefined) throw invalid("args", `kanban: no card ${id} on this board`);
	return copyCard(found);
}

function checkBlockers(cards: readonly Card[], card: string | undefined, blockedBy: readonly string[]): string[] {
	const wanted = [...new Set(blockedBy)];
	for (const id of wanted) {
		if (id === card) throw invalid("args", "kanban: a card cannot be blocked by itself");
		if (!cards.some((each) => each.id === id)) {
			throw invalid("args", "kanban: a blocker must be a card on the same board");
		}
	}
	if (card !== undefined && hasCycle(dependencyGraph(cards, { card, blockedBy: wanted }))) {
		throw invalid("args", "kanban: cards cannot wait for each other in a loop");
	}
	return wanted;
}

export default defineFacet((host, self) => {
	serveStore(host);
	serveRequestTypes(self, [Review]);
	serveWork(host);
	serveEngine(host);
	thingServer(host, BoardKind, {
		implement: ({ thing, workspace, caller, self }) => {
			const board = thing as BoardId;
			const store: Store = self.get(KanbanStore, {});
			// Taken here, never in a method: a registry is given only while the board is made.
			const runtime = self.registry(ServerRuntime);
			const boardLive = self.liveQuery(store.boards.one, { board }, { first: 1 });
			const cardsLive = self.liveQuery(store.cards.ofBoard, { board }, { first: 100_000 });

			const boardRow = async (ctx: Ctx<PiRoamPrincipal>) => {
				const row = await store.board({ board }, ctx);
				if (row !== null) return row;
				// A board thing can outlive its stored row (a reset removes rows and keeps things): the first person to
				// open it gives it its columns again, rather than a board that can never hold a card.
				if (caller.kind !== "person") throw invalid("args", `kanban: no board ${board}`);
				return store.seedBoard(
					{ board, workspace, owner: caller.person, config: FIRST_CONFIG, statuses: [...FIRST_STATUSES] },
					ctx,
				);
			};

			// A session's control takes the server only, so a person's comment or stop reaches the card's agent as the
			// server's own call: with the caller's context it is refused, and the agent never hears of it.
			const controlled = (
				session: SessionId,
				call: (control: Reference<typeof SessionControl>, root: Ctx<PiRoamPrincipal>) => Promise<unknown>,
				ctx: Ctx<PiRoamPrincipal>,
			) =>
				runtime.value.host.root(async (root) => {
					const control = await root.get(SessionControl, { session });
					try {
						await call(control, root);
					} finally {
						control.release();
					}
				}, ctx);

			const authorOf = (ctx: Ctx<PiRoamPrincipal>): Author => {
				const who = ctx.principal;
				if (caller.kind === "person") {
					return {
						kind: "person",
						id: caller.person,
						name: who?.kind === "person" ? who.name : "Someone",
					};
				}
				if (caller.kind === "agent") return { kind: "agent", id: caller.session, name: "Agent" };
				return { kind: "server", id: "", name: "Server" };
			};

			const save = async (card: Card, ctx: Ctx<PiRoamPrincipal>) =>
				copyCard((await store.putCard({ board, card: card.id, body: card }, ctx)).body);

			return {
				config: () => self.derive([boardLive], ([{ rows }]) => rows[0]?.config ?? FIRST_CONFIG),
				// A board whose row is gone (a reset removes rows and keeps things) still shows its columns; the first
				// card made on it seeds the row again.
				statuses: () => self.derive([boardLive], ([{ rows }]) => rows[0]?.statuses ?? [...FIRST_STATUSES]),
				cards: () => self.derive([cardsLive], ([{ rows }]) => rows.map((row) => row.body)),

				create: async (input: NewCard, ctx) => {
					const row = await boardRow(ctx);
					const cards = await store.cardsNow({ board }, ctx);
					const title = titleOf(input.title);
					const description = descriptionOf(input.description ?? "");
					const status = targetStatus(row.statuses, input.status);
					const blockedBy = checkBlockers(cards, undefined, input.blockedBy ?? []);
					const author = authorOf(ctx);
					const responsible =
						author.kind === "person" && ctx.principal?.kind === "person"
							? { person: ctx.principal.person, name: ctx.principal.name }
							: { person: row.owner, name: "" };
					const now = epochNow();
					const body: Card = {
						id: uuidv7(),
						number: row.numbered + 1,
						title,
						description,
						status: status.id,
						order: orderAtEnd(cards, status.id),
						labels: cleanLabels(input.labels),
						blockedBy,
						archived: false,
						author,
						createdAt: now,
						updatedAt: now,
						worker: input.worker ?? "agent",
						responsible,
						session: null,
						branch: "",
						worktree: "",
						baseCommit: "",
						job: null,
						problem: null,
						progress: "",
						progressAt: null,
						autoStart: false,
						comments: [],
					};
					return copyCard((await store.addCard({ board, body }, ctx)).body);
				},

				edit: async ({ card: id, ...change }: CardChange, ctx) => {
					const cards = await store.cardsNow({ board }, ctx);
					const before = cardOf(cards, id);
					const title = change.title === undefined ? before.title : titleOf(change.title);
					const description =
						change.description === undefined ? before.description : descriptionOf(change.description);
					const labels = change.labels === undefined ? before.labels : cleanLabels(change.labels);
					const blockedBy =
						change.blockedBy === undefined ? before.blockedBy : checkBlockers(cards, id, change.blockedBy);
					return save({ ...before, title, description, labels, blockedBy, updatedAt: epochNow() }, ctx);
				},

				move: async ({ card: id, status: statusId }, ctx) => {
					const row = await boardRow(ctx);
					const cards = await store.cardsNow({ board }, ctx);
					const before = cardOf(cards, id);
					const target = row.statuses.find((status) => status.id === statusId);
					if (target === undefined) throw invalid("args", `kanban: no column ${statusId}`);
					if (before.status === target.id) return before;
					if (target.stage !== "backlog") {
						const blockers = unfinishedBlockers(before, cards, row.statuses);
						if (blockers.length > 0) {
							const numbers = blockers.map((blocker) => `#${blocker.number}`).join(", ");
							throw invalid("args", `kanban: card #${before.number} is blocked by ${numbers}`);
						}
					}
					return save(
						{
							...before,
							status: target.id,
							order: orderAtEnd(cards, target.id),
							// Only Backlog holds a queue: a card moved out of it is no longer waiting for room.
							autoStart: target.stage === "backlog" && before.autoStart,
							updatedAt: epochNow(),
						},
						ctx,
					);
				},

				comment: async ({ card: id, text: raw, files: brought = [] }, ctx) => {
					const text = raw.trim();
					if (text === "" && brought.length === 0) throw invalid("args", "kanban: a comment needs text or a file");
					if (text.length > CARD_COMMENT_MAX) {
						throw invalid("args", `kanban: a comment may have at most ${CARD_COMMENT_MAX} characters`);
					}
					const cards = await store.cardsNow({ board }, ctx);
					const before = cardOf(cards, id);
					if (before.comments.length >= CARD_COMMENTS_MAX) {
						throw invalid("args", "kanban: this card has too many comments");
					}
					const kept = brought.length === 0 ? [] : await store.attachmentsOf({ board, card: id }, ctx);
					const files = [...new Set(brought)].map((attachment) => {
						const file = kept.find((each) => each.attachment === attachment);
						if (file === undefined) throw invalid("args", "kanban: this card has no such file");
						return file;
					});
					const at = epochNow();
					const author = authorOf(ctx);
					const comment = {
						id: uuidv7(),
						author,
						text,
						at,
						...(files.length === 0 ? {} : { files: files.map((file) => file.attachment) }),
					};
					const saved = await save({ ...before, updatedAt: at, comments: [...before.comments, comment] }, ctx);
					// The comment is on the card first; a person's comment then reaches the card's agent as one input, so
					// the doer reads it at its next step. A refused send leaves the comment standing.
					if (before.session !== null && author.kind === "person") {
						try {
							await controlled(
								before.session,
								(control, root) =>
									control.send(
										{
											text: [
												`Comment on your card #${before.number} ${before.title}:`,
												text,
												filesSaid(board, id, files),
											]
												.filter((part) => part !== "")
												.join("\n\n"),
											author: { kind: "person", person: author.id as never, name: author.name },
											requestId: `kanban:comment:${comment.id}`,
											whenBusy: "followUp",
										},
										root,
									),
								ctx,
							);
						} catch {
							// The card keeps the comment; the agent reads it with the next input it gets.
						}
					}
					return saved;
				},

				archive: async ({ card: id, archived }, ctx) => {
					const cards = await store.cardsNow({ board }, ctx);
					const before = cardOf(cards, id);
					return save({ ...before, archived, updatedAt: epochNow() }, ctx);
				},

				start: async ({ card: id }, ctx) => {
					const row = await boardRow(ctx);
					const cards = await store.cardsNow({ board }, ctx);
					const before = cardOf(cards, id);
					if (before.archived) throw invalid("args", "kanban: an archived card cannot start");
					if (before.worker !== "agent") throw invalid("args", "kanban: this card is assigned to a person to do");
					if (before.job !== null) return before;
					const stage = stageOf(row.statuses, before.status);
					if (stage === "review" || stage === "done")
						throw invalid("args", "kanban: this card has already started");
					// A card that is already running is left alone: starting it again would queue a second job and re-run
					// the setup in a live worktree. A stopped card (no session) may start again.
					if (before.session !== null && before.problem === null && stage === "working") return before;
					const blockers = unfinishedBlockers(before, cards, row.statuses);
					if (blockers.length > 0) {
						const numbers = blockers.map((blocker) => `#${blocker.number}`).join(", ");
						throw invalid("args", `kanban: card #${before.number} is blocked by ${numbers}`);
					}
					if (row.config.paused) throw invalid("args", "kanban: the board is paused");
					const busy = cards.filter(
						(other) =>
							other.id !== before.id &&
							!other.archived &&
							other.worker === "agent" &&
							(other.job?.kind === "start" ||
								(other.session !== null &&
									other.problem === null &&
									stageOf(row.statuses, other.status) === "working")),
					).length;
					const now = epochNow();
					if (busy >= row.config.atOnce) {
						// The queue is filled from Backlog alone, so a stopped or failed card waits there: left in its
						// working column it would say Queued and never start.
						const backlog = targetStatus(row.statuses, undefined);
						return save(
							{
								...before,
								status: backlog.id,
								order: stage === "backlog" ? before.order : orderAtEnd(cards, backlog.id),
								autoStart: true,
								problem: null,
								progress: "Queued",
								progressAt: null,
								updatedAt: now,
							},
							ctx,
						);
					}
					const working = row.statuses.find((status) => status.stage === "working");
					if (working === undefined) throw invalid("args", "kanban: the board has no In progress column");
					return save(
						{
							...before,
							status: working.id,
							order: orderAtEnd(cards, working.id),
							autoStart: false,
							problem: null,
							progress: "Queued",
							progressAt: epochNow(),
							job: { kind: "start", step: "queued", since: now },
							updatedAt: now,
						},
						ctx,
					);
				},

				stop: async ({ card: id }, ctx) => {
					const cards = await store.cardsNow({ board }, ctx);
					const before = cardOf(cards, id);
					if (before.session !== null) {
						try {
							await controlled(before.session, (control, root) => control.stop({}, root), ctx);
						} catch {
							// The session may already be gone; the card still records the stop.
						}
					}
					return save(
						{
							...before,
							job: null,
							// The session is let go with the stop: a stopped card must not hold a place in the board's
							// capacity forever. Starting again makes or assigns one as usual.
							session: null,
							oldSessions: letGo(before),
							autoStart: false,
							problem: null,
							progress: "Stopped",
							progressAt: epochNow(),
							updatedAt: epochNow(),
						},
						ctx,
					);
				},

				progress: async ({ card: id, text }, ctx) => {
					const cards = await store.cardsNow({ board }, ctx);
					const before = cardOf(cards, id);
					if (caller.kind !== "agent" || before.session !== caller.session) {
						throw forbidden("kanban: only the card's own agent may report progress");
					}
					const at = epochNow();
					return save({ ...before, progress: text.trim().slice(0, 200), progressAt: at, updatedAt: at }, ctx);
				},

				block: async ({ card: id, blockedBy }, ctx) => {
					const cards = await store.cardsNow({ board }, ctx);
					const before = cardOf(cards, id);
					if (caller.kind !== "agent" || before.session !== caller.session) {
						throw forbidden("kanban: only the card's own agent may block its card");
					}
					const wanted = checkBlockers(cards, id, [...before.blockedBy, ...blockedBy]);
					if (wanted.length > 50) {
						throw invalid("args", "kanban: a card waits for at most 50 others; move the rest to another card");
					}
					return save({ ...before, blockedBy: wanted, updatedAt: epochNow() }, ctx);
				},

				ready: async ({ card: id, summary, tests, request }, ctx) => {
					const row = await boardRow(ctx);
					const cards = await store.cardsNow({ board }, ctx);
					const before = cardOf(cards, id);
					if (caller.kind !== "agent" || before.session !== caller.session) {
						throw forbidden("kanban: only the card's own agent may offer it for review");
					}
					const stage = stageOf(row.statuses, before.status);
					if (stage !== "working") throw invalid("args", "kanban: only a working card can be offered for review");
					const review = row.statuses.find((status) => status.stage === "review");
					if (review === undefined) throw invalid("args", "kanban: the board has no Review column");
					const at = epochNow();
					const author = authorOf(ctx);
					const saved = await save(
						{
							...before,
							status: review.id,
							order: orderAtEnd(cards, review.id),
							progress: "",
							progressAt: null,
							problem: null,
							updatedAt: at,
							comments: roomForComments(before.comments, {
								id: uuidv7(),
								author,
								text: `Review: ${summary}\n\nTests: ${tests}`,
								at,
							}),
						},
						ctx,
					);
					await store.addReview({ board, card: id, request, summary, tests }, ctx);
					return saved;
				},

				finish: async ({ card: id, summary }, ctx) => {
					const row = await boardRow(ctx);
					const cards = await store.cardsNow({ board }, ctx);
					const before = cardOf(cards, id);
					if (caller.kind !== "agent" || before.session !== caller.session) {
						throw forbidden("kanban: only the card's own agent may finish it");
					}
					const stage = stageOf(row.statuses, before.status);
					if (stage !== "working") throw invalid("args", "kanban: only a working card can finish");
					if (before.job !== null) throw invalid("args", "kanban: the card is busy");
					const saved = await save(
						{
							...before,
							job: { kind: "finish", step: "queued", since: epochNow() },
							finishSummary: summary,
							problem: null,
							updatedAt: epochNow(),
						},
						ctx,
					);
					return saved;
				},

				reviews: async (_args, ctx) => {
					await boardRow(ctx);
					const rows = await store.reviews({}, ctx);
					return rows.filter((row) => row.board === board).reverse();
				},
				land: async ({ card: id }, ctx) => {
					const row = await boardRow(ctx);
					// Checked here and not in the tool: whoever is no person lands only where the board says agents may, and
					// only work that was offered for review.
					if (caller.kind !== "person") {
						if (!row.config.agentsLand) {
							throw invalid(
								"args",
								"kanban: agents may not land work on this board; offer it with `ready`, and a person lands it",
							);
						}
						const stored = await store.card({ board, card: id }, ctx);
						if (stored === null) throw invalid("args", "kanban: no such card");
						if (stageOf(row.statuses, stored.body.status) !== "review") {
							throw invalid("args", "kanban: an agent lands only a card in Review; offer it with `ready` first");
						}
					}
					return copyCard(
						await runtime.value.host.root(
							async (root) => (await root.get(KanbanWork, {})).land({ board, card: id }, root),
							ctx,
						),
					);
				},
				beginAttachment: async ({ card: id, name, type, size, checksum }, ctx) => {
					await boardRow(ctx);
					if (size > ATTACHMENT_BYTES_MAX) {
						throw invalid("args", `kanban: a file is at most ${ATTACHMENT_BYTES_MAX} bytes`);
					}
					if ((await store.card({ board, card: id }, ctx)) === null) {
						throw invalid("args", `kanban: no card ${id} on this board`);
					}
					// One part carries four base64 characters per three bytes; the last part may be short.
					const perPart = Math.floor(ATTACHMENT_PART_CHARS / 4) * 3;
					const attachment = uuidv7();
					const parts = size === 0 ? 0 : Math.ceil(size / perPart);
					await store.beginAttachment(
						{
							board,
							attachment,
							card: id,
							name,
							type,
							size,
							checksum,
							parts,
							max: ATTACHMENTS_MAX,
							createdAt: epochNow(),
							author: authorOf(ctx),
						},
						ctx,
					);
					return { attachment, parts };
				},
				putAttachmentPart: async ({ attachment, part, data }, ctx) => {
					await boardRow(ctx);
					const kept = await store.attachment({ board, attachment }, ctx);
					if (kept === null) throw invalid("args", "kanban: this board has no such file");
					if (part < 0 || part >= kept.parts) throw invalid("args", "kanban: that part is not in the file");
					await store.putAttachmentPart({ board, attachment, part, data }, ctx);
					return null;
				},
				dropAttachment: async ({ attachment }, ctx) => {
					await boardRow(ctx);
					await store.dropAttachment({ board, attachment }, ctx);
					return null;
				},
				attachments: async ({ card: id }, ctx) => {
					await boardRow(ctx);
					return store.attachmentsOf({ board, card: id }, ctx);
				},
				attachmentPart: async ({ attachment, part }, ctx) => {
					await boardRow(ctx);
					return store.attachmentPart({ board, attachment, part }, ctx);
				},
				changes: async ({ card: id }, ctx) => {
					await boardRow(ctx);
					return runtime.value.host.root(
						async (root) => (await root.get(KanbanWork, {})).changes({ board, card: id }, root),
						ctx,
					);
				},

				configure: async (change: ConfigChange, ctx) => {
					const row = await boardRow(ctx);
					const worktrees = change.worktrees?.trim();
					if (worktrees !== undefined && worktrees === "")
						throw invalid("args", "kanban: the worktree folder cannot be empty");
					if (change.agentsLand === true && caller.kind !== "person") {
						throw invalid("args", "kanban: only a person may let agents land work");
					}
					// Every field the change names is merged; a field left out stays as it was.
					const config = {
						...row.config,
						...(change.base === undefined ? {} : { base: change.base.trim() }),
						...(worktrees === undefined ? {} : { worktrees }),
						...(change.setup === undefined
							? {}
							: { setup: change.setup.map((line) => line.trim()).filter(Boolean) }),
						...(change.atOnce === undefined ? {} : { atOnce: change.atOnce }),
						...(change.paused === undefined ? {} : { paused: change.paused }),
						...(change.shape === undefined ? {} : { shape: change.shape }),
						...(change.checks === undefined
							? {}
							: { checks: change.checks.map((line) => line.trim()).filter(Boolean) }),
						...(change.publish === undefined ? {} : { publish: change.publish }),
						...(change.steward === undefined ? {} : { steward: change.steward }),
						...(change.agentsLand === undefined ? {} : { agentsLand: change.agentsLand }),
					};
					const saved = await store.putBoard({ board, config, statuses: row.statuses }, ctx);
					return saved.config;
				},
			};
		},
		making: async ({ thing, workspace, by }, ctx) => {
			const things = await ctx.get(Things, {});
			const owner = by.kind === "person" ? by.person : await things.owner({}, ctx);
			const alone = await (await ctx.get(KanbanStore, {})).addBoard(
				{ board: thing as BoardId, workspace, owner },
				ctx,
			);
			if (!alone) throw invalid("args", "kanban: this place already has a board (one board per project for now)");
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(KanbanStore, {})).removeBoard({ board: thing as BoardId }, ctx);
		},
	});
});
