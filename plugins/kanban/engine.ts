// The server's card lifecycle loop: advance persisted start jobs through worktree, setup, session and assignment;
// fill free agent slots from cards waiting in Backlog. Every completed step is written before the next starts, so
// a restart continues where the work stopped.

import {
	type Ctx,
	contribute,
	idOf,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sessionOf,
	sleep,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, RequestOutcomeOf, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineKeep, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { AgentKind, SessionControl, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { Attachment, BoardId, Card, Publish } from "./contract.ts";
import {
	baseBranch,
	baseCommitOf,
	bringBranch,
	clearCardWork,
	ensureWorktree,
	headOf,
	landCardWork,
	openPullRequest,
	type Repo,
	type Run,
	repoOf,
	runChecks,
	runCommands,
	slug,
	worktreePath,
} from "./git.ts";
import { takenBack } from "./offers-server.ts";
import { kanbanPlugin } from "./plugin.ts";
import {
	filesSaid,
	holdsSlot,
	letGo,
	orderAtEnd,
	REST_MS,
	roomForComments,
	stageOf,
	stewardBrief,
	stewardNeeds,
	turnEndedOf,
	unfinishedBlockers,
} from "./rules.ts";
import { changeCard, KanbanStore, type Store, type StoredBoard, type StoredCard } from "./store.ts";

const POLL_MS = (): number => Number(process.env.KANBAN_POLL_MS || 1_500);

const restMs = (): number => Number(process.env.KANBAN_REST_MS || REST_MS);

/** Runs git/commands on the board's machine without a shell for structured git arguments. */
export async function runOn(
	things: Reference<typeof Things>,
	keep: MachineKeep,
	workspace: WorkspaceId,
	machine: MachineId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Run> {
	// The machine is reached for each command, not once for the job: a setup may run for half an hour, and the keeper
	// says a host is good only until its connection drops.
	const first = await reachMachine(things, keep, workspace, machine, ctx);
	if (first === undefined) throw new Error("The board's machine cannot be reached.");
	void first;
	return async (command, options) => {
		const host = await reachMachine(things, keep, workspace, machine, ctx);
		if (host === undefined) {
			return { code: 127, out: "", err: "The board's machine cannot be reached." };
		}
		let out = "";
		let err = "";
		const result = await host.env.exec(
			command,
			{
				cwd: options.cwd,
				env: { GIT_TERMINAL_PROMPT: "0", GIT_EDITOR: "true", GH_PROMPT_DISABLED: "1", LC_ALL: "C" },
				...(options.timeout === undefined ? {} : { timeout: options.timeout }),
				onOutput: (text: string, _context: unknown, info: { stream?: string }) => {
					if (info.stream === "stderr") err = `${err}${text}`.slice(-64_000);
					else out = `${out}${text}`.slice(0, 64_000);
				},
			},
			ctx,
		);
		if (result.ok) return { code: result.value.exitCode, out, err };
		return {
			code: 127,
			out,
			err: `${err}\n${result.error.code === "timeout" ? "It took too long and was stopped." : result.error.message}`,
		};
	};
}

/** The project's folder and machine from its Session defaults; null when it has none. */
export async function projectLocation(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<Location | null> {
	// The nearest Session defaults, not only one living here: a board made in a session's place finds the project's.
	const list = await ctx.get(ThingsList, { workspace, kind: SessionDefaultsKind.name, from: "" });
	const rows = (await until(list.list, () => true, ctx)).rows;
	const found = rows.filter((row) => !row.hidden).at(-1);
	if (found === undefined) return null;
	const thing = idOf(SessionDefaultsKind, found);
	if (thing === undefined) return null;
	const owner = found.from ?? workspace;
	const read = withTicks(await ctx.get(SessionDefaultsKind.contract, { workspace: owner, thing }), "read");
	if (read === undefined) return null;
	const defaults = await until(read.defaults, () => true, ctx);
	return defaults.location?.kind === "folder" ? defaults.location.location : null;
}

function errorWords(error: unknown): string {
	return (error instanceof Error ? error.message : String(error)).trim().slice(0, 4_000);
}

function assignment(board: StoredBoard, card: Card, files: readonly Attachment[]): string {
	return [
		`You are working on Kanban card #${card.number}: ${card.title}`,
		`Board thing id: ${board.board}`,
		`Card id: ${card.id}`,
		card.description.trim() === "" ? "" : `Description:\n${card.description}`,
		filesSaid(board.board, card.id, files),
		card.comments.length === 0 ? "" : "People have commented on it: read them with the board's `card` tool first.",
		card.blockedBy.length === 0 ? "" : `It was blocked by cards that are now Done.`,
		`You work in the card's own Git worktree (${card.worktree}) on branch ${card.branch}. Keep your changes there.`,
		card.base === undefined ? "" : `The branch started from ${card.base}, and your work goes back to it.`,
		"Keep the card current with its board tools: `progress` for one short line at each step (a card without one looks stuck), `comment` for decisions and findings, `block` when it must wait for another card.",
		"When the work is done, commit it on this branch and call `ready` with a summary and how you tested it: a person reviews it from there. If the card needed no code, call `finish` with the answer instead. Do not merge or push yourself.",
	]
		.filter((line) => line !== "")
		.join("\n\n");
}

/** Ends `row`'s job, the one `since` then, with what it ran into. */
async function fail(
	store: Store,
	row: StoredCard,
	since: number | undefined,
	error: unknown,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	// A person who stopped the card ended its job: what that ran into is no problem of the card's, nor of a later start's.
	await changeCard(
		store,
		row,
		(card) =>
			card.job === null || card.job.since !== since
				? undefined
				: { ...card, job: null, progress: "", problem: errorWords(error), updatedAt: Date.now() as never },
		ctx,
	);
}

/**
 * The branch `card` starts from and lands on: its own choice, else the board's. Never the card's own branch: landed on
 * itself, its work would go with the branch when that is cleared. One only origin has is made here first, also for a card
 * that was sent to it after it started: call this in the repository's turn (`inTurn`).
 */
async function baseFor(run: Run, repo: Repo, board: StoredBoard, card: Card, branch = card.branch): Promise<string> {
	const asked = card.base ?? board.config.base;
	await bringBranch(run, repo, asked);
	const base = await baseBranch(run, repo, asked);
	if (base === branch) throw new Error(`"${base}" is this card's own branch; pick another for it to go to.`);
	return base;
}

/** What runs in each repository, by machine and Git folder: its last piece of work. */
const repoWork = new Map<string, Promise<unknown>>();

/**
 * Runs `work` once whatever else this server does to `repo` is done: cards start and land side by side, but two of them
 * changing one repository's branches and worktrees at once would trip over each other's locks and base.
 */
async function inTurn<T>(machine: MachineId, repo: Repo, work: () => Promise<T>): Promise<T> {
	const key = `${machine} ${repo.common}`;
	const mine = (repoWork.get(key) ?? Promise.resolve()).then(work);
	const settled = mine.catch(() => undefined);
	repoWork.set(key, settled);
	try {
		return await mine;
	} finally {
		if (repoWork.get(key) === settled) repoWork.delete(key);
	}
}

/** The card's job was ended (a Stop) or replaced while a step ran: the loop leaves the card alone. */
class JobEnded extends Error {}

async function advanceStart(
	store: Store,
	things: Reference<typeof Things>,
	keep: MachineKeep,
	board: StoredBoard,
	row: StoredCard,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const card = { ...row.body };
	try {
		// A paused board starts nothing: the job waits where it is and resumes when the board does.
		if (board.config.paused) return;
		const location = await projectLocation(board.workspace, ctx);
		if (location === null) throw new Error("The project has no folder in its Session defaults.");
		const run = await runOn(things, keep, board.workspace, location.machine, ctx);
		const repo = await repoOf(run, location.folder);
		if (repo === undefined) throw new Error(`The project folder ${location.folder} is not in a Git repository.`);
		const branch = card.branch || `card/${card.number}-${slug(card.title)}`;
		const base = await inTurn(location.machine, repo, () => baseFor(run, repo, board, card, branch));
		const baseCommit = await baseCommitOf(run, repo, base);
		const path = card.worktree || worktreePath(repo, board.config.worktrees, `${card.number}-${slug(card.title)}`);
		const next = async (patch: Partial<Card>, step: "worktree" | "setup" | "session" | "assigning" | null) => {
			// The card is read again before each step's write: a setup or a session can take minutes, and a person may
			// have commented, moved or archived the card meanwhile. Only the fields this step owns are written, on the
			// body as it stands now, so nothing a person did is undone.
			const { step: was, since } = card.job ?? {};
			const saved = await changeCard(
				store,
				row,
				(fresh) => {
					if (fresh.job === null || fresh.job.step !== was || fresh.job.since !== since) throw new JobEnded();
					return {
						...fresh,
						...patch,
						job: step === null ? null : { kind: "start", step, since: Date.now() as never },
						updatedAt: Date.now() as never,
					};
				},
				ctx,
			);
			if (saved === null) throw new JobEnded();
			Object.assign(card, saved);
		};
		if (card.job?.step === "queued") {
			await next({ branch, worktree: path, baseCommit }, "worktree");
		}
		if (card.job?.step === "worktree") {
			await inTurn(location.machine, repo, () =>
				ensureWorktree(run, repo, { branch: card.branch, path: card.worktree, base }),
			);
			await next({}, "setup");
		}
		if (card.job?.step === "setup") {
			await runCommands(run, card.worktree, board.config.setup);
			await next({}, "session");
		}
		if (card.job?.step === "session") {
			let session = card.session;
			if (session === null) {
				const made = await makeWorkspace(
					things,
					SessionWorkspace,
					{
						workspace: board.workspace,
						name: `#${card.number} ${card.title}`,
						input: {
							nameFromFirstMessage: false,
							location: {
								kind: "folder",
								location: { machine: location.machine, folder: card.worktree },
							},
						},
						by: { kind: "person", person: board.owner },
					},
					ctx,
				);
				session = sessionOf(made.workspace);
				try {
					await next({ session }, "assigning");
				} catch (error) {
					// Stopped while the session was being made: no card has it, so it is put away rather than left behind.
					await archiveSession(session, ctx);
					throw error;
				}
			} else await next({ session }, "assigning");
		}
		if (card.job?.step === "assigning" && card.session !== null) {
			const files = await store.attachmentsOf({ board: board.board, card: card.id }, ctx);
			const control = await ctx.get(SessionControl, { session: card.session });
			try {
				await control.send(
					{
						text: assignment(board, card, files),
						author: { kind: "plugin", plugin: kanbanPlugin.name, name: "Kanban" },
						// The job's own start time is in the id: a retry of this attempt is placed once, while a new start
						// gets a new id — a constant id would be silently deduplicated and never reach the agent.
						requestId: `kanban:assign:${card.id}:${card.job.since}`,
						whenBusy: "followUp",
					},
					ctx,
				);
			} catch (error) {
				// A session that cannot be reached (it ended, it was deleted) is let go, so the next Retry makes a new
				// one instead of failing at the same place forever.
				await next({ session: null, oldSessions: letGo(card) }, "session");
				throw error;
			} finally {
				control.release();
			}
			// The new session has the work: the ones before it leave the lists of open sessions, and stay in Archive.
			for (const old of card.oldSessions ?? []) if (old !== card.session) await archiveSession(old, ctx);
			await next(
				{
					progress: "Running",
					progressAt: Date.now() as never,
					problem: null,
					turnEnded: undefined,
					oldSessions: [],
				},
				null,
			);
		}
	} catch (error) {
		if (error instanceof JobEnded) return;
		await fail(store, row, card.job?.since, error, ctx);
	}
}

async function advanceFinish(
	store: Store,
	things: Reference<typeof Things>,
	keep: MachineKeep,
	board: StoredBoard,
	row: StoredCard,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const card = row.body;
	try {
		const location = await projectLocation(board.workspace, ctx);
		if (location === null) throw new Error("The project has no folder in its Session defaults.");
		const run = await runOn(things, keep, board.workspace, location.machine, ctx);
		const repo = await repoOf(run, location.folder);
		if (repo === undefined) throw new Error("The project folder is not in a Git repository.");
		if (card.worktree !== "" && card.branch !== "") {
			// Looked at in its turn, not before: what the agent commits while others hold the repository is seen too.
			await inTurn(location.machine, repo, async () => {
				const status = await run(["git", "status", "--porcelain"], { cwd: card.worktree });
				if (status.code !== 0) throw new Error(status.err.trim() || "Could not inspect the card worktree.");
				if (status.out.trim() !== "")
					throw new Error(`finish refused: the worktree has uncommitted changes:\n${status.out.trim()}`);
				const base = await baseFor(run, repo, board, card);
				const head = await headOf(run, repo, card.branch);
				const ahead = await run(["git", "rev-list", "--count", `${base}..${head}`], { cwd: repo.top });
				if (ahead.code !== 0) throw new Error(ahead.err.trim() || "Could not inspect the card branch.");
				if (Number(ahead.out.trim()) > 0)
					throw new Error(
						`finish refused: the branch has ${ahead.out.trim()} unlanded commit(s). Use ready or land instead.`,
					);
				const kept = await clearWork(run, repo, location, card, head, ctx);
				if (kept !== undefined) throw new Error(`finish refused: ${kept}.`);
			});
		}
		const done = board.statuses.find((entry) => entry.stage === "done");
		if (done === undefined) throw new Error("The board has no Done column.");
		const now = Date.now();
		// What a person wrote on the card while the worktree went stays on it; one they took out of work stays there.
		await changeCard(
			store,
			row,
			(fresh) =>
				fresh.job?.kind !== "finish"
					? undefined
					: {
							...fresh,
							status: done.id,
							job: null,
							problem: null,
							worktree: "",
							branch: "",
							progress: "Finished",
							progressAt: now as never,
							finishSummary: undefined,
							updatedAt: now as never,
							comments: roomForComments(fresh.comments, {
								id: uuidv7(),
								author: { kind: "agent", id: card.session ?? "", name: "Agent" },
								text: card.finishSummary ?? "Finished.",
								at: now as never,
							}),
						},
			ctx,
		);
	} catch (error) {
		await fail(store, row, card.job?.since, error, ctx);
	}
}

/**
 * Removes a card's work, its session moved to the project folder first, or moved back when the work has to stay. Answers
 * why it stayed. The move is given a moment and no more: whatever else waits for the repository waits for this.
 */
async function clearWork(run: Run, repo: Repo, to: Location, card: Card, head: string, ctx: Ctx<PiRoamPrincipal>) {
	const move = async (location: Location) => {
		if (card.session === null) return;
		await Promise.race([moveSession(card.session, location, ctx), sleep(MOVE_MS, ctx)]).catch(() => undefined);
	};
	await move(to);
	const kept = await clearCardWork(run, repo, { worktree: card.worktree, branch: card.branch, head });
	if (kept !== undefined) await move({ ...to, folder: card.worktree as Location["folder"] });
	return kept;
}

/** How long a session has to move out of a worktree before the worktree goes. */
const MOVE_MS = 10_000;

/** Archives `session` where it lives. One that is gone already, or can't be archived, never holds its card up. */
async function archiveSession(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	try {
		const own = await ctx.get(Workspace, { workspace: session });
		try {
			const { parent } = own.info.value;
			if (parent === null) return;
			const above = await ctx.get(Workspace, { workspace: parent });
			try {
				await withTicks(above, "move")?.archiveWorkspace({ workspace: session, archived: true }, ctx);
			} finally {
				above.release();
			}
		} finally {
			own.release();
		}
	} catch {
		// Tidying only: the card's own work goes on.
	}
}

async function moveSession(
	session: string,
	to: { readonly machine: MachineId; readonly folder: string },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const list = await ctx.get(ThingsList, { workspace: session as never, kind: AgentKind.name, from: "" });
	const rows = (await until(list.list, () => true, ctx)).rows;
	// Rows come down from the farthest workspace above first: the session's own agent thing is the last one here, and
	// an agent from above is no session's agent thing.
	const own = rows.filter((row) => row.from === null).at(-1);
	if (own === undefined) return;
	const thing = idOf(AgentKind, own as never);
	if (thing === undefined) return;
	const agent = await ctx.get(AgentKind.contract, { workspace: session as never, thing });
	const configure = withTicks(agent, "configure");
	if (configure === undefined) return;
	const main = await until(agent.main, (key) => key !== null, ctx);
	if (main === null) return;
	await configure.moveLocation(
		{
			conversation: main,
			location: to as never,
		},
		ctx,
	);
}

/**
 * Lands a card as its board says: the base moved locally (and pushed), or a pull request opened. Every way a card lands
 * — a review's answer, the board's Land, the agent's `land` tool — comes through here, so none skips the checks or the
 * board's choice of publishing — or `publish`, what the person landing this one chose instead.
 */
export async function landCard(
	things: Reference<typeof Things>,
	keep: MachineKeep,
	on: StoredBoard,
	row: StoredCard,
	publish: Publish | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Card> {
	const board = publish === undefined ? on : { ...on, config: { ...on.config, publish } };
	// The board's Land and a review's answer may come together: the card lands once.
	if (landing.has(row.card)) throw invalid("args", "kanban: this card is being landed already");
	landing.add(row.card);
	try {
		return await landOnce(things, keep, board, row, ctx);
	} finally {
		landing.delete(row.card);
	}
}

/** The cards being landed now. */
const landing = new Set<string>();

/** Whether `card` is being landed now: what is said on it meanwhile must not put it back to work. */
export function isLanding(card: Card["id"]): boolean {
	return landing.has(card);
}

/** `card` with what landing it changed: whatever else was written on it while it landed stays. */
export function withLanding(card: Card, landed: Card): Card {
	const { status, progress, progressAt, problem, branch, worktree, baseCommit, updatedAt } = landed;
	return { ...card, status, progress, progressAt, problem, job: null, branch, worktree, baseCommit, updatedAt };
}

async function landOnce(
	things: Reference<typeof Things>,
	keep: MachineKeep,
	board: StoredBoard,
	row: StoredCard,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Card> {
	const card = row.body;
	if (card.worktree === "" || card.branch === "") throw new Error("The card has no worktree to land.");
	const location = await projectLocation(board.workspace, ctx);
	if (location === null) throw new Error("The project has no folder in its Session defaults.");
	const run = await runOn(things, keep, board.workspace, location.machine, ctx);
	const repo = await repoOf(run, location.folder);
	if (repo === undefined) throw new Error("The project folder is not in a Git repository.");
	const status = await run(["git", "status", "--porcelain"], { cwd: card.worktree });
	if (status.code !== 0) throw new Error(status.err || "Could not inspect the card worktree.");
	if (status.out.trim() !== "")
		throw new Error("The card worktree still has uncommitted changes; commit them before landing.");
	const base = await inTurn(location.machine, repo, () => baseFor(run, repo, board, card));
	// The board's checks judge the work before anything moves; the first that fails stops the landing with its output.
	await runChecks(run, card.worktree, board.config.checks);
	const done = board.statuses.find((entry) => entry.stage === "done");
	if (done === undefined) throw new Error("The board has no Done column.");
	if (board.config.publish === "pr") {
		// The base is left to the pull request, and the branch and worktree stay for what its reviewers ask.
		const url = await openPullRequest(run, repo, {
			branch: card.branch,
			base,
			title: `Land #${card.number} ${card.title}`,
			body: `Landed from the board's Review: card #${card.number}.`,
		});
		return {
			...card,
			status: done.id,
			progress: `PR ${url}`,
			progressAt: Date.now() as never,
			problem: null,
			updatedAt: Date.now() as never,
		};
	}
	return inTurn(location.machine, repo, async () => {
		const before = await headOf(run, repo, card.branch);
		const { landed } = await landCardWork(run, repo, {
			worktree: card.worktree,
			branch: card.branch,
			base,
			shape: board.config.shape,
			message: `Land #${card.number} ${card.title}`,
		});
		// Pushing is the board's choice; a failed push leaves the card landed and says so rather than pretending it failed.
		let pushNote = "";
		if (board.config.publish === "push") {
			const remotes = await run(["git", "remote"], { cwd: repo.top });
			if (remotes.out.trim() !== "") {
				const push = await run(["git", "push", "--quiet", "origin", `refs/heads/${base}:refs/heads/${base}`], {
					cwd: repo.top,
					timeout: 120_000,
				});
				if (push.code !== 0) {
					pushNote = ` (push failed: ${(push.err.trim() || push.out.trim()).split("\n")[0]?.slice(0, 200)})`;
				}
			}
		}
		// A rebase moved the branch to what landed; otherwise what landed is where it was.
		const head = board.config.shape === "rebase" ? landed : before;
		const kept = await clearWork(run, repo, location, card, head, ctx);
		return {
			...card,
			status: done.id,
			...(kept === undefined ? { worktree: "", branch: "" } : {}),
			baseCommit: landed,
			progress: `Landed ${landed.slice(0, 8)}${pushNote}${kept === undefined ? "" : ` (worktree kept: ${kept.split("\n")[0]?.slice(0, 200)})`}`,
			progressAt: Date.now() as never,
			problem: null,
			updatedAt: Date.now() as never,
		};
	});
}

/** Starts a piece of a card's work, unless one runs already for `card`; it goes on beside the loop. */
type Launch = (
	card: string,
	work: (things: Reference<typeof Things>, ctx: Ctx<PiRoamPrincipal>) => Promise<void>,
) => void;

async function tick(
	store: Store,
	things: Reference<typeof Things>,
	keep: MachineKeep,
	launch: Launch,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const boards = await store.allBoards({}, ctx);
	for (const { board, card, body } of await store.allCards({}, ctx)) {
		if (body.job === null) continue;
		launch(card, async (things, ctx) => {
			// Read again: the job this pass saw may have ended with the work before this one.
			const row = await store.card({ board, card }, ctx);
			const on = await store.board({ board }, ctx);
			if (row === null || on === null) return;
			if (row.body.job?.kind === "start") await advanceStart(store, things, keep, on, row, ctx);
			if (row.body.job?.kind === "finish") await advanceFinish(store, things, keep, on, row, ctx);
		});
	}
	for (const review of await store.reviews({}, ctx)) {
		launch(review.card, (things, ctx) => followReview(store, things, keep, review, ctx));
	}
	for (const board of boards) {
		// Before the queue is filled: a card whose agent stopped gives its place to the next one.
		try {
			await followAgents(store, things, board, ctx);
		} catch {
			// What the sessions say is read again at the next pass.
		}
	}
	for (const board of boards) {
		// A steward that cannot be woken must never stall the boards' own work: the queue behind it still runs.
		try {
			await advanceSteward(store, things, board, ctx);
		} catch {
			// The board keeps what it has; the steward is tried again once its cards need one.
		}
	}
	for (const board of boards) {
		if (board.config.paused) continue;
		const nowCards = await store.cardsNow({ board: board.board }, ctx);
		const busy = nowCards.filter((card) => holdsSlot(card, board.statuses)).length;
		let room = board.config.atOnce - busy;
		if (room <= 0) continue;
		const queued = nowCards
			.filter(
				(card) =>
					card.autoStart &&
					!card.archived &&
					card.worker === "agent" &&
					card.job === null &&
					stageOf(board.statuses, card.status) === "backlog" &&
					unfinishedBlockers(card, nowCards, board.statuses).length === 0,
			)
			.sort((a, b) => a.order - b.order || a.number - b.number);
		const working = board.statuses.find((status) => status.stage === "working");
		if (working === undefined) continue;
		for (const card of queued) {
			if (room <= 0) break;
			// It may have been moved, archived or taken out of the queue since: then it is left as it is.
			await changeCard(
				store,
				{ board: board.board, card: card.id },
				(fresh) => {
					const waits = fresh.autoStart && !fresh.archived && fresh.job === null && fresh.status === card.status;
					if (!waits) return undefined;
					const now = Date.now() as never;
					return {
						...fresh,
						status: working.id,
						order: orderAtEnd(nowCards, working.id),
						autoStart: false,
						job: { kind: "start", step: "queued", since: now },
						progress: "Queued",
						progressAt: now,
						problem: null,
						updatedAt: now,
					};
				},
				ctx,
				{ atOnce: board.config.atOnce, full: (fresh) => fresh },
			);
			room -= 1;
		}
	}
}

/** Writes on each of a board's cards whether its agent ended its turn, as the card's session reports it now. */
async function followAgents(
	store: Store,
	things: Reference<typeof Things>,
	board: StoredBoard,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const cards = (await store.cardsNow({ board: board.board }, ctx)).filter(
		(card) =>
			card.turnEnded !== undefined ||
			(card.session !== null && !card.archived && stageOf(board.statuses, card.status) === "working"),
	);
	const rows = cards.flatMap((card) => (card.session === null ? [] : [card.session as never]));
	const facts = new Map(
		(rows.length === 0 ? [] : await things.factsOf({ rows }, ctx)).map((each) => [each.row as string, each]),
	);
	for (const { id, session } of cards) {
		await changeCard(
			store,
			{ board: board.board, card: id },
			(card) => {
				// Another session since the facts were read: they say nothing of it.
				if (card.session !== session) return undefined;
				const ended = turnEndedOf(
					card,
					board.statuses,
					session === null ? undefined : facts.get(session),
					Date.now(),
					restMs(),
				);
				const same =
					ended?.failed === card.turnEnded?.failed && (ended === undefined) === (card.turnEnded === undefined);
				return same ? undefined : { ...card, turnEnded: ended, updatedAt: Date.now() as never };
			},
			ctx,
		);
	}
}

/**
 * Wakes a board's steward when its cards need one: a failure, an agent that stopped or went silent, work to land. At
 * most once every five minutes, in a session of the board's own, told what needs doing and holding the board's tools.
 */
async function advanceSteward(
	store: Store,
	things: Reference<typeof Things>,
	board: StoredBoard,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	if (!board.config.steward) return;
	const at = Date.now();
	const wokeAt = board.stewardAt ?? 0;
	if (wokeAt !== 0 && at - wokeAt < 5 * 60_000) return;
	const cards = await store.cardsNow({ board: board.board }, ctx);
	const needs = stewardNeeds(cards, board.statuses, at);
	// Work only a person may land is no reason to wake it: there would be nothing it could do.
	const toLand = board.config.agentsLand ? needs.review.length : 0;
	if (needs.failed.length + needs.stopped.length + needs.quiet.length + toLand === 0) return;
	let session: ReturnType<typeof sessionOf> | null =
		board.steward === undefined || board.steward === "" ? null : sessionOf(board.steward as never);
	if (session === null) {
		const location = await projectLocation(board.workspace, ctx);
		const made = await makeWorkspace(
			things,
			SessionWorkspace,
			{
				workspace: board.workspace,
				name: "Board steward",
				input: {
					nameFromFirstMessage: false,
					...(location === null
						? {}
						: {
								location: {
									kind: "folder" as const,
									location: { machine: location.machine, folder: location.folder },
								},
							}),
				},
				by: { kind: "person", person: board.owner },
			},
			ctx,
		);
		session = sessionOf(made.workspace);
	}
	await store.setSteward({ board: board.board, session, at }, ctx);
	const control = await ctx.get(SessionControl, { session });
	try {
		await control.send(
			{
				text: stewardBrief(board.board, board.statuses, cards, at, board.config.agentsLand),
				author: { kind: "plugin", plugin: kanbanPlugin.name, name: "Kanban steward" },
				requestId: `kanban:steward:${board.board}:${at}`,
				whenBusy: "followUp",
			},
			ctx,
		);
	} catch (error) {
		// A session that is gone is forgotten, so the next waking makes a fresh one instead of failing forever.
		await store.setSteward({ board: board.board, session: "" }, ctx);
		throw error;
	} finally {
		control.release();
	}
}

/**
 * Carries out the answer to one card's review. The review's row goes last, once the answer is on the card: a server that
 * stops halfway finds it again and finishes, where a row removed first would lose what the person said.
 */
async function followReview(
	store: Store,
	things: Reference<typeof Things>,
	keep: MachineKeep,
	review: { readonly board: BoardId; readonly card: Card["id"]; readonly request: string },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const at = { board: review.board, card: review.card };
	const settled = () => store.removeReview({ ...at, request: review.request }, ctx);
	const row = await store.card(at, ctx);
	const board = await store.board({ board: review.board }, ctx);
	const waits = (card: Card) => board !== null && !card.archived && stageOf(board.statuses, card.status) === "review";
	// A card that left Review was settled by moving it: the request is taken back, or its session would go on saying it
	// needs a person. The row stays until it is, so a machine that is away is asked again.
	if (row === null || board === null || !waits(row.body)) {
		// A stopped card's agent is its last session, which asked.
		const asked = row?.body.session ?? row?.body.oldSessions?.at(-1) ?? null;
		if (await takenBack(asked, review.request as never, ctx)) await settled();
		return;
	}
	const ref = await ctx.get(RequestOutcomeOf, { request: review.request as never });
	const outcome = await until(ref.outcome, () => true, ctx);
	if (outcome.kind === "open") return;
	// Sent back by a comment and offered anew since this pass began: the answer is to the offer before.
	const current = (await store.reviews({}, ctx)).some((each) => each.request === review.request);
	if (!current) return;
	/** Writes `problem` on the card where it is. */
	const says = (problem: string) =>
		changeCard(
			store,
			at,
			(card) => (waits(card) ? { ...card, problem, updatedAt: Date.now() as never } : undefined),
			ctx,
		);
	/** Puts the card back to work, with `problem` or with `comment` for its agent. */
	const sendBack = async (
		problem: string | null,
		comment?: Pick<Card["comments"][number], "author" | "text">,
	): Promise<void> => {
		const working = board.statuses.find((status) => status.stage === "working");
		if (working === undefined) return;
		const others = await store.cardsNow({ board: review.board }, ctx);
		const now = Date.now() as never;
		await changeCard(
			store,
			at,
			(card) =>
				!waits(card)
					? undefined
					: {
							...card,
							status: working.id,
							order: orderAtEnd(others, working.id),
							problem,
							turnEnded: undefined,
							progress: "",
							// A card sent back is working again: its quiet timer starts now, so a silent agent is noticed.
							progressAt: now,
							updatedAt: now,
							comments:
								comment === undefined
									? card.comments
									: roomForComments(card.comments, { id: uuidv7(), ...comment, at: now }),
						},
			ctx,
		);
	};
	if (outcome.kind === "gone") {
		// The request no longer exists (a removal took it): the row goes, and the card says why it needs a person.
		await says("The review request is gone; offer the card again or move it yourself.");
	} else if (outcome.kind === "expired") {
		await sendBack("The review request expired; carry on and offer the card again.");
	} else if (outcome.kind === "declined") {
		await sendBack("The review was declined; carry on and offer the card again.");
	} else if (outcome.kind === "closed") {
		await sendBack("The review request closed; carry on and offer the card again.");
	} else if (outcome.kind === "resolved") {
		const answer = outcome.result as { land: true; publish?: Publish } | { land: false; text: string };
		if (answer.land) {
			try {
				const landed = await landCard(things, keep, board, row, answer.publish, ctx);
				await changeCard(store, at, (card) => withLanding(card, landed), ctx);
			} catch (error) {
				await says(errorWords(error));
			}
		} else {
			// The agent is told first, under the request's own id: told again after a restart, it hears it once.
			const told = await tellChanges(review.request, row.body.session, answer.text, ctx);
			const who = outcome.answers[0];
			await sendBack(told ? null : "The card's agent could not be told what to change. Start the card again.", {
				author: { kind: "person", id: who?.person ?? "", name: who?.name ?? "Someone" },
				text: answer.text,
			});
		}
	}
	await settled();
}

/** Sends a card's agent what a review asked to change; whether it took it. A card without an agent has none to tell. */
async function tellChanges(
	request: string,
	session: SessionId | null,
	text: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<boolean> {
	if (session === null) return true;
	try {
		const control = await ctx.get(SessionControl, { session });
		try {
			await control.send(
				{
					text,
					author: { kind: "plugin", plugin: kanbanPlugin.name, name: "Kanban review" },
					requestId: `kanban:changes:${request}`,
					whenBusy: "followUp",
				},
				ctx,
			);
		} finally {
			control.release();
		}
		return true;
	} catch {
		return false;
	}
}

/** Serves the lifecycle polling loop. */
export function serveEngine(host: Parameters<typeof contribute>[0]): void {
	contribute(host, kanbanPlugin.id("engine"), (self) => {
		const store = self.get(KanbanStore, {});
		const runtime = self.registry(ServerRuntime);
		const keep = self.registry(MachineConnections);
		self.onLive(async (ctx) => {
			// A card's work runs beside the loop: a long setup or landing holds up no other card and no other board.
			const running = new Map<string, Promise<void>>();
			const launch: Launch = (card, work) => {
				if (running.has(card)) return;
				const done = runtime.value.host
					.root(async (root) => work(await root.get(Things, {}), root), ctx)
					// What it did not write is found again by the next pass.
					.catch(() => undefined)
					.finally(() => running.delete(card));
				running.set(card, done);
			};
			while (!ctx.abortSignal?.aborted) {
				try {
					await runtime.value.host.root(async (root) => {
						const things = await root.get(Things, {});
						await tick(store, things, keep.value, launch, root);
					}, ctx);
				} catch {
					if (ctx.abortSignal?.aborted) break;
				}
				await sleep(POLL_MS(), ctx).catch(() => undefined);
			}
			await Promise.all(running.values());
		});
	});
}
