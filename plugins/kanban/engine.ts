// The server's card lifecycle loop: advance persisted start jobs through worktree, setup, session and assignment;
// fill free agent slots from cards waiting in Backlog. Every completed step is written before the next starts, so
// a restart continues where the work stopped.

import {
	type Ctx,
	contribute,
	idOf,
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
import type { Attachment, Card } from "./contract.ts";
import {
	baseBranch,
	baseCommitOf,
	ensureWorktree,
	landCardWork,
	openPullRequest,
	type Run,
	repoOf,
	runChecks,
	runCommands,
	slug,
	worktreePath,
} from "./git.ts";
import { kanbanPlugin } from "./plugin.ts";
import {
	filesSaid,
	letGo,
	orderAtEnd,
	roomForComments,
	stageOf,
	stewardBrief,
	stewardNeeds,
	unfinishedBlockers,
} from "./rules.ts";
import { KanbanStore, type Store, type StoredBoard, type StoredCard } from "./store.ts";

const POLL_MS = (): number => Number(process.env.KANBAN_POLL_MS || 1_500);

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
		"Keep the card current with its board tools: `progress` for one short line at each step (a card without one looks stuck), `comment` for decisions and findings, `block` when it must wait for another card.",
		"When the work is done, commit it on this branch and call `ready` with a summary and how you tested it: a person reviews it from there. If the card needed no code, call `finish` with the answer instead. Do not merge or push yourself.",
	]
		.filter((line) => line !== "")
		.join("\n\n");
}

async function fail(store: Store, row: StoredCard, error: unknown, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const now = Date.now();
	// The card as it stands now: the step that failed may have run for minutes, and a comment made meanwhile stays.
	const fresh = await store.card({ board: row.board, card: row.card }, ctx);
	// A person who stopped the card ended its job: what the job then ran into is no longer the card's problem.
	if (fresh === null || fresh.body.job === null) return;
	await store.putCard(
		{
			board: row.board,
			card: row.card,
			body: {
				...fresh.body,
				job: null,
				progress: "",
				problem: errorWords(error),
				updatedAt: now as never,
			},
			expectedRev: fresh.rev,
		},
		ctx,
	);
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
	const card = row.body;
	try {
		// A paused board starts nothing: the job waits where it is and resumes when the board does.
		if (board.config.paused) return;
		const location = await projectLocation(board.workspace, ctx);
		if (location === null) throw new Error("The project has no folder in its Session defaults.");
		const run = await runOn(things, keep, board.workspace, location.machine, ctx);
		const repo = await repoOf(run, location.folder);
		if (repo === undefined) throw new Error(`The project folder ${location.folder} is not in a Git repository.`);
		const base = await baseBranch(run, repo, board.config.base);
		const baseCommit = await baseCommitOf(run, repo, base);
		const branch = card.branch || `card/${card.number}-${slug(card.title)}`;
		const path = card.worktree || worktreePath(repo, board.config.worktrees, `${card.number}-${slug(card.title)}`);
		const next = async (patch: Partial<Card>, step: "worktree" | "setup" | "session" | "assigning" | null) => {
			// The card is read again before each step's write: a setup or a session can take minutes, and a person may
			// have commented, moved or archived the card meanwhile. Only the fields this step owns are written, on the
			// body as it stands now, so nothing a person did is undone.
			const fresh = await store.card({ board: board.board, card: row.card }, ctx);
			const job = fresh?.body.job ?? null;
			if (fresh === null || job === null || job.step !== card.job?.step || job.since !== card.job.since) {
				throw new JobEnded();
			}
			const body: Card = {
				...fresh.body,
				...patch,
				job: step === null ? null : { kind: "start", step, since: Date.now() as never },
				updatedAt: Date.now() as never,
			};
			const saved = await store.putCard({ board: board.board, card: row.card, body, expectedRev: fresh.rev }, ctx);
			Object.assign(row, saved);
			Object.assign(card, saved.body);
		};
		if (card.job?.step === "queued") {
			await next({ branch, worktree: path, baseCommit }, "worktree");
		}
		if (card.job?.step === "worktree") {
			await ensureWorktree(run, repo, { branch: card.branch, path: card.worktree, base });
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
			await next({ progress: "Running", progressAt: Date.now() as never, problem: null, oldSessions: [] }, null);
		}
	} catch (error) {
		if (error instanceof JobEnded) return;
		await fail(store, row, error, ctx);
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
			const status = await run(["git", "status", "--porcelain"], { cwd: card.worktree });
			if (status.code !== 0) throw new Error(status.err.trim() || "Could not inspect the card worktree.");
			if (status.out.trim() !== "")
				throw new Error(`finish refused: the worktree has uncommitted changes:\n${status.out.trim()}`);
			const base = await baseBranch(run, repo, board.config.base);
			const ahead = await run(["git", "rev-list", "--count", `${base}..${card.branch}`], { cwd: repo.top });
			if (ahead.code !== 0) throw new Error(ahead.err.trim() || "Could not inspect the card branch.");
			if (Number(ahead.out.trim()) > 0)
				throw new Error(
					`finish refused: the branch has ${ahead.out.trim()} unlanded commit(s). Use ready or land instead.`,
				);
			if (card.session !== null) await moveSession(card.session, location, ctx).catch(() => undefined);
			const removed = await run(["git", "worktree", "remove", card.worktree], { cwd: repo.top });
			if (removed.code !== 0) throw new Error(removed.err.trim() || "Could not remove the worktree.");
			await run(["git", "branch", "-D", card.branch], { cwd: repo.top });
		}
		const done = board.statuses.find((entry) => entry.stage === "done");
		if (done === undefined) throw new Error("The board has no Done column.");
		const now = Date.now();
		// What a person wrote on the card while the worktree went stays on it.
		const fresh = await store.card({ board: board.board, card: row.card }, ctx);
		if (fresh === null) return;
		await store.putCard(
			{
				board: board.board,
				card: row.card,
				expectedRev: fresh.rev,
				body: {
					...fresh.body,
					status: done.id,
					job: null,
					problem: null,
					worktree: "",
					branch: "",
					progress: "Finished",
					progressAt: Date.now() as never,
					finishSummary: undefined,
					updatedAt: now as never,
					comments: roomForComments(fresh.body.comments, {
						id: uuidv7(),
						author: { kind: "agent", id: card.session ?? "", name: "Agent" },
						text: card.finishSummary ?? "Finished.",
						at: now as never,
					}),
				},
			},
			ctx,
		);
	} catch (error) {
		await fail(store, row, error, ctx);
	}
}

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
 * board's choice of publishing.
 */
export async function landCard(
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
	const base = await baseBranch(run, repo, board.config.base);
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
			});
			if (push.code !== 0) {
				pushNote = ` (push failed: ${(push.err.trim() || push.out.trim()).split("\n")[0]?.slice(0, 200)})`;
			}
		}
	}
	if (card.session !== null) await moveSession(card.session, location, ctx).catch(() => undefined);
	const removed = await run(["git", "worktree", "remove", card.worktree], { cwd: repo.top });
	if (removed.code !== 0) throw new Error(removed.err.trim() || "Could not remove the worktree.");
	await run(["git", "branch", "-D", card.branch], { cwd: repo.top });
	return {
		...card,
		status: done.id,
		worktree: "",
		branch: "",
		baseCommit: landed,
		progress: `Landed ${landed.slice(0, 8)}${pushNote}`,
		progressAt: Date.now() as never,
		problem: null,
		updatedAt: Date.now() as never,
	};
}

async function tick(
	store: Store,
	things: Reference<typeof Things>,
	keep: MachineKeep,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const boards = await store.allBoards({}, ctx);
	const boardById = new Map(boards.map((board) => [board.board, board]));
	const cards = await store.allCards({}, ctx);
	for (const row of cards) {
		if (row.body.job?.kind === "start") {
			const board = boardById.get(row.board);
			if (board !== undefined) await advanceStart(store, things, keep, board, row, ctx);
		}
		if (row.body.job?.kind === "finish") {
			const board = boardById.get(row.board);
			if (board !== undefined) await advanceFinish(store, things, keep, board, row, ctx);
		}
	}
	await followReviews(store, things, keep, ctx);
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
		const busy = nowCards.filter(
			(card) =>
				!card.archived &&
				card.worker === "agent" &&
				(card.job?.kind === "start" ||
					(card.session !== null && card.problem === null && stageOf(board.statuses, card.status) === "working")),
		).length;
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
			const now = Date.now();
			await store.putCard(
				{
					board: board.board,
					card: card.id,
					body: {
						...card,
						status: working.id,
						order: orderAtEnd(nowCards, working.id),
						autoStart: false,
						job: { kind: "start", step: "queued", since: now as never },
						progress: "Queued",
						progressAt: now as never,
						problem: null,
						updatedAt: now as never,
					},
				},
				ctx,
			);
			room -= 1;
		}
	}
}

/**
 * Wakes a board's steward when its cards need one: a failure, a silenced agent, work to land. At most once every five
 * minutes, in a session of the board's own, told what needs doing and holding the board's tools.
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
	if (needs.failed.length + needs.quiet.length + toLand === 0) return;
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

async function followReviews(
	store: Store,
	things: Reference<typeof Things>,
	keep: MachineKeep,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const reviews = await store.reviews({}, ctx);
	for (const review of reviews) {
		// A card that left Review was settled by moving it: the request no longer asks anything, so its row goes.
		const moved = await store.card({ board: review.board, card: review.card }, ctx);
		const boardNow = await store.board({ board: review.board }, ctx);
		if (
			moved === null ||
			boardNow === null ||
			stageOf(boardNow.statuses, moved.body.status) !== "review" ||
			moved.body.archived
		) {
			await store.removeReview({ board: review.board, card: review.card }, ctx);
			continue;
		}
		const ref = await ctx.get(RequestOutcomeOf, { request: review.request as never });
		const outcome = await until(ref.outcome, () => true, ctx);
		if (outcome.kind === "open") continue;
		await store.removeReview({ board: review.board, card: review.card }, ctx);
		const board = await store.board({ board: review.board }, ctx);
		const row = await store.card({ board: review.board, card: review.card }, ctx);
		if (board === null || row === null) continue;
		if (outcome.kind === "gone") {
			// The request no longer exists (a removal took it): the row goes, and the card says why it needs a person.
			await store.putCard(
				{
					board: review.board,
					card: review.card,
					body: {
						...row.body,
						problem: "The review request is gone; offer the card again or move it yourself.",
						updatedAt: Date.now() as never,
					},
					expectedRev: row.rev,
				},
				ctx,
			);
			continue;
		}
		if (outcome.kind === "expired" || outcome.kind === "declined" || outcome.kind === "closed") {
			// Nobody answered: the card returns to Working with the reason, instead of sitting in Review with no request.
			const working = board.statuses.find((status) => status.stage === "working");
			if (working === undefined) continue;
			const at = Date.now();
			await store.putCard(
				{
					board: review.board,
					card: review.card,
					body: {
						...row.body,
						status: working.id,
						order: orderAtEnd(
							(await store.cardsNow({ board: review.board }, ctx)).filter((each) => each.id !== review.card),
							working.id,
						),
						progress: "",
						progressAt: at as never,
						problem:
							outcome.kind === "expired"
								? "The review request expired; carry on and offer the card again."
								: outcome.kind === "declined"
									? "The review was declined; carry on and offer the card again."
									: "The review request closed; carry on and offer the card again.",
						updatedAt: at as never,
					},
					expectedRev: row.rev,
				},
				ctx,
			);
			continue;
		}
		if (outcome.kind === "resolved") {
			const answer = outcome.result as { land: true } | { land: false; text: string };
			if (answer.land) {
				try {
					const landed = await landCard(things, keep, board, row, ctx);
					const fresh = await store.card({ board: review.board, card: review.card }, ctx);
					if (fresh !== null) {
						await store.putCard(
							{
								board: review.board,
								card: review.card,
								body: {
									...fresh.body,
									status: landed.status,
									progress: landed.progress,
									progressAt: landed.progressAt,
									problem: landed.problem,
									job: landed.job,
									session: landed.session,
									branch: landed.branch,
									worktree: landed.worktree,
									baseCommit: landed.baseCommit,
									updatedAt: landed.updatedAt,
								},
								expectedRev: fresh.rev,
							},
							ctx,
						);
					}
				} catch (error) {
					const fresh = await store.card({ board: review.board, card: review.card }, ctx);
					if (fresh !== null) {
						await store.putCard(
							{
								board: review.board,
								card: review.card,
								body: { ...fresh.body, problem: errorWords(error), updatedAt: Date.now() as never },
								expectedRev: fresh.rev,
							},
							ctx,
						);
					}
				}
				continue;
			}
			const working = board.statuses.find((status) => status.stage === "working");
			if (working === undefined) continue;
			const who = outcome.answers[0];
			const at = Date.now();
			const body = {
				...row.body,
				status: working.id,
				problem: null,
				progress: "",
				// A card sent back is working again: its quiet timer starts now, so a silent agent is noticed.
				progressAt: at as never,
				updatedAt: at as never,
				comments: roomForComments(row.body.comments, {
					id: uuidv7(),
					author: { kind: "person" as const, id: who?.person ?? "", name: who?.name ?? "Someone" },
					text: answer.text,
					at: at as never,
				}),
			};
			await store.putCard({ board: review.board, card: review.card, body }, ctx);
			if (row.body.session !== null) {
				const control = await ctx.get(SessionControl, { session: row.body.session });
				try {
					await control.send(
						{
							text: answer.text,
							author: { kind: "plugin", plugin: "kanban" as never, name: "Kanban review" },
							requestId: `kanban:changes:${row.card}:${at}`,
							whenBusy: "followUp",
						},
						ctx,
					);
				} finally {
					control.release();
				}
			}
		}
	}
}

/** Serves the lifecycle polling loop. */
export function serveEngine(host: Parameters<typeof contribute>[0]): void {
	contribute(host, kanbanPlugin.id("engine"), (self) => {
		const store = self.get(KanbanStore, {});
		const runtime = self.registry(ServerRuntime);
		const keep = self.registry(MachineConnections);
		self.onLive(async (ctx) => {
			while (!ctx.abortSignal?.aborted) {
				try {
					await runtime.value.host.root(async (root) => {
						const things = await root.get(Things, {});
						await tick(store, things, keep.value, root);
					}, ctx);
				} catch {
					if (ctx.abortSignal?.aborted) return;
				}
				await sleep(POLL_MS(), ctx);
			}
		});
	});
}
