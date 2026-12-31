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
	Proposal,
	Review,
	type Status,
} from "./contract.ts";
import { isLanding, serveEngine } from "./engine.ts";
import { serveOffers } from "./offers-server.ts";
import {
	cleanLabels,
	comesBack,
	dependencyGraph,
	filesSaid,
	hasCycle,
	hasStopped,
	letGo,
	orderAtEnd,
	roomForComments,
	stageOf,
	unfinishedBlockers,
	wokenBy,
} from "./rules.ts";
import { changeCard, KanbanStore, type Store, type StoredBoard, serveStore } from "./store.ts";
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

/** `base` as a card keeps it: the branch's own name, however it was typed; nothing for the board's own branch. */
function baseAsked(raw: string | undefined): Pick<Card, "base"> {
	const base = (raw?.trim() ?? "").replace(/^origin\//, "");
	return { base: base === "" ? undefined : base };
}

/** What a stop writes on `before`: its session is let go, or a stopped card would hold a place on the board forever. */
function stoppedNow(
	before: Card,
): Pick<Card, "job" | "session" | "oldSessions" | "progress" | "progressAt" | "turnEnded"> {
	return {
		job: null,
		session: null,
		oldSessions: letGo(before),
		progress: "Stopped",
		progressAt: epochNow(),
		turnEnded: undefined,
	};
}

/** What an agent is told with a comment on work it had offered: its card is its own again. */
const BACK_IN_WORK =
	"Your card is back in progress. Do what this asks, commit what you change, then call `ready` again to offer the card, also when nothing had to change.";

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
	serveRequestTypes(self, [Review, Proposal]);
	serveWork(host);
	serveEngine(host);
	serveOffers(host);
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

			/**
			 * Refuses a card's own branch from an agent where agents land work: it could aim its work at any branch, while a
			 * person let agents land on the board's.
			 */
			const checkBase = (base: string | undefined, row: StoredBoard) => {
				if (base === undefined || caller.kind === "person" || !row.config.agentsLand) return;
				throw invalid("args", "kanban: agents land work on this board, so only a person picks a card's branch");
			};

			/** A new card of `input` at the end of its column among `cards`, by the caller; the store numbers it. */
			const newCard = (
				input: NewCard,
				row: StoredBoard,
				cards: readonly Card[],
				ctx: Ctx<PiRoamPrincipal>,
			): Card => {
				const status = targetStatus(row.statuses, input.status);
				const author = authorOf(ctx);
				const now = epochNow();
				return {
					id: uuidv7(),
					number: row.numbered + 1,
					title: titleOf(input.title),
					description: descriptionOf(input.description ?? ""),
					status: status.id,
					order: orderAtEnd(cards, status.id),
					labels: cleanLabels(input.labels),
					blockedBy: checkBlockers(cards, undefined, input.blockedBy ?? []),
					archived: false,
					author,
					createdAt: now,
					updatedAt: now,
					worker: input.worker ?? "agent",
					responsible:
						author.kind === "person" && ctx.principal?.kind === "person"
							? { person: ctx.principal.person, name: ctx.principal.name }
							: { person: row.owner, name: "" },
					session: null,
					branch: "",
					worktree: "",
					baseCommit: "",
					...baseAsked(input.base),
					job: null,
					problem: null,
					progress: "",
					progressAt: null,
					autoStart: false,
					comments: [],
				};
			};

			/** Changes card `id` (see `changeCard`); `make` answers `before` itself to leave the card as it is. */
			const change = async (
				id: Card["id"],
				make: (before: Card, cards: readonly Card[]) => Card,
				ctx: Ctx<PiRoamPrincipal>,
				slot?: { readonly atOnce: number; readonly full: (before: Card, cards: readonly Card[]) => Card },
			): Promise<Card> => {
				let kept = false;
				const asked = (how: typeof make) => async (body: Card) => {
					const cards = await store.cardsNow({ board }, ctx);
					const before = copyCard(body);
					const next = how(before, cards);
					kept = next === before;
					return next;
				};
				const saved = await changeCard(
					store,
					{ board, card: id },
					async (body) => {
						const next = await asked(make)(body);
						return kept ? undefined : next;
					},
					ctx,
					slot === undefined ? undefined : { atOnce: slot.atOnce, full: asked(slot.full) },
				);
				if (saved === null) throw invalid("args", `kanban: no card ${id} on this board`);
				return copyCard(saved);
			};

			/** Whether an agent is on `card`, or being put on it. */
			const isAtWork = (card: Card, statuses: readonly Status[]) =>
				card.job !== null || (card.session !== null && stageOf(statuses, card.status) === "working");

			/** Stops the run of a session its card let go of. One that is gone already needs no stopping. */
			const stopRun = async (session: SessionId | null, ctx: Ctx<PiRoamPrincipal>) => {
				if (session === null) return;
				await controlled(session, (control, root) => control.stop({}, root), ctx).catch(() => undefined);
			};

			return {
				config: () => self.derive([boardLive], ([{ rows }]) => rows[0]?.config ?? FIRST_CONFIG),
				// A board whose row is gone (a reset removes rows and keeps things) still shows its columns; the first
				// card made on it seeds the row again.
				statuses: () => self.derive([boardLive], ([{ rows }]) => rows[0]?.statuses ?? [...FIRST_STATUSES]),
				cards: () => self.derive([cardsLive], ([{ rows }]) => rows.map((row) => row.body)),

				create: async (input: NewCard, ctx) => {
					const row = await boardRow(ctx);
					checkBase(input.base, row);
					const body = newCard(input, row, await store.cardsNow({ board }, ctx), ctx);
					return copyCard((await store.addCard({ board, body }, ctx)).body);
				},

				accept: async ({ request, cards: asked }, ctx) => {
					const row = await boardRow(ctx);
					const cards = await store.cardsNow({ board }, ctx);
					const bodies: Card[] = [];
					// Each after the ones before it, in the order the agent proposed them.
					for (const input of asked) bodies.push(newCard(input, row, [...cards, ...bodies], ctx));
					return (await store.addProposed({ board, request, bodies }, ctx)).map(copyCard);
				},

				edit: async ({ card: id, ...asked }: CardChange, ctx) => {
					checkBase(asked.base, await boardRow(ctx));
					return change(
						id,
						(before, cards) => {
							const { base } = asked.base === undefined ? before : baseAsked(asked.base);
							if (base !== before.base && (before.job !== null || isLanding(before.id))) {
								throw invalid("args", "kanban: the card is busy; change its branch once that is done");
							}
							if (base !== undefined && base === before.branch) {
								throw invalid("args", "kanban: that is the card's own branch; pick another for it to go to");
							}
							return {
								...before,
								base,
								title: asked.title === undefined ? before.title : titleOf(asked.title),
								description:
									asked.description === undefined ? before.description : descriptionOf(asked.description),
								labels: asked.labels === undefined ? before.labels : cleanLabels(asked.labels),
								blockedBy:
									asked.blockedBy === undefined ? before.blockedBy : checkBlockers(cards, id, asked.blockedBy),
								updatedAt: epochNow(),
							};
						},
						ctx,
					);
				},

				move: async ({ card: id, status: statusId }, ctx) => {
					const { statuses } = await boardRow(ctx);
					const target = statuses.find((status) => status.id === statusId);
					if (target === undefined) throw invalid("args", `kanban: no column ${statusId}`);
					let stopped: SessionId | null = null;
					const moved = await change(
						id,
						(before, cards) => {
							stopped = null;
							if (before.status === target.id) return before;
							// Checked here and not only on the page: Done by an agent's own hand would skip the review.
							if (
								caller.kind !== "person" &&
								target.stage === "done" &&
								stageOf(statuses, before.status) !== "done" &&
								(before.worktree !== "" || before.session !== null || before.job !== null)
							) {
								throw invalid(
									"args",
									"kanban: work on a card reaches Done by landing: offer it with `ready`, or call `finish` when it needed no code",
								);
							}
							if (target.stage !== "backlog") {
								const blockers = unfinishedBlockers(before, cards, statuses);
								if (blockers.length > 0) {
									const numbers = blockers.map((blocker) => `#${blocker.number}`).join(", ");
									throw invalid("args", `kanban: card #${before.number} is blocked by ${numbers}`);
								}
							}
							// A card taken out of work takes its agent off it, or the agent would run on unseen and uncounted.
							// An agent that puts its own card back isn't cut off in the middle of its step.
							const own = caller.kind === "agent" && before.session === caller.session;
							const leaves = (target.stage === "backlog" || target.stage === "done") && !own;
							const stops = leaves && isAtWork(before, statuses);
							// One in Review keeps its session, whose run a comment may have started again: that stops too.
							if (leaves) stopped = before.session;
							return {
								...before,
								...(stops
									? { job: null, session: null, oldSessions: letGo(before), progress: "", progressAt: null }
									: {}),
								status: target.id,
								order: orderAtEnd(cards, target.id),
								// Only Backlog holds a queue: a card moved out of it is no longer waiting for room.
								autoStart: target.stage === "backlog" && before.autoStart,
								updatedAt: epochNow(),
							};
						},
						ctx,
					);
					await stopRun(stopped, ctx);
					return moved;
				},

				comment: async ({ card: id, text: raw, files: brought = [] }, ctx) => {
					const { statuses } = await boardRow(ctx);
					const text = raw.trim();
					if (text === "" && brought.length === 0) throw invalid("args", "kanban: a comment needs text or a file");
					if (text.length > CARD_COMMENT_MAX) {
						throw invalid("args", `kanban: a comment may have at most ${CARD_COMMENT_MAX} characters`);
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
					const saved = await change(
						id,
						(before) => {
							if (before.comments.length >= CARD_COMMENTS_MAX) {
								throw invalid("args", "kanban: this card has too many comments");
							}
							return { ...before, updatedAt: at, comments: [...before.comments, comment] };
						},
						ctx,
					);
					// The comment is on the card first; a person's comment then reaches the card's agent as one input, so
					// the doer reads it at its next step. A refused send leaves the comment standing.
					if (saved.session !== null && author.kind === "person") {
						// The work is offered again after it: the review waiting now is of work that is about to change.
						const back = comesBack(saved, statuses) && !isLanding(id);
						try {
							await controlled(
								saved.session,
								(control, root) =>
									control.send(
										{
											text: [
												`Comment on your card #${saved.number} ${saved.title}:`,
												text,
												filesSaid(board, id, files),
												back ? BACK_IN_WORK : "",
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
							// The card keeps the comment where it is; the agent reads it with the next input it gets.
							return saved;
						}
						// Its review is taken back by the engine, which finds the card out of Review.
						return await change(
							id,
							(before, cards) =>
								before.session !== saved.session || isLanding(id)
									? before
									: wokenBy(before, cards, statuses, epochNow()),
							ctx,
						);
					}
					return saved;
				},

				archive: async ({ card: id, archived }, ctx) => {
					const { statuses } = await boardRow(ctx);
					let stopped: SessionId | null = null;
					const saved = await change(
						id,
						(before) => {
							const stops = archived && isAtWork(before, statuses);
							// Whatever column it is in: a comment may have set its agent to work again.
							stopped = archived ? before.session : null;
							return {
								...before,
								...(stops ? stoppedNow(before) : {}),
								...(archived ? { autoStart: false } : {}),
								archived,
								updatedAt: epochNow(),
							};
						},
						ctx,
					);
					await stopRun(stopped, ctx);
					return saved;
				},

				start: async ({ card: id }, ctx) => {
					const { statuses, config } = await boardRow(ctx);
					const start = (before: Card, cards: readonly Card[]): Card => {
						if (before.archived) throw invalid("args", "kanban: an archived card cannot start");
						if (before.worker !== "agent") {
							throw invalid("args", "kanban: this card is assigned to a person to do");
						}
						if (before.job !== null) return before;
						const stage = stageOf(statuses, before.status);
						if (stage === "review" || stage === "done") {
							throw invalid("args", "kanban: this card has already started");
						}
						// A card that is already running is left alone: starting it again would queue a second job and re-run
						// the setup in a live worktree. A stopped card (no session) may start again.
						// One whose agent ended its turn is told to go on, in the session it has.
						if (
							before.session !== null &&
							before.problem === null &&
							stage === "working" &&
							!hasStopped(before, statuses)
						) {
							return before;
						}
						const blockers = unfinishedBlockers(before, cards, statuses);
						if (blockers.length > 0) {
							const numbers = blockers.map((blocker) => `#${blocker.number}`).join(", ");
							throw invalid("args", `kanban: card #${before.number} is blocked by ${numbers}`);
						}
						if (config.paused) throw invalid("args", "kanban: the board is paused");
						const working = statuses.find((status) => status.stage === "working");
						if (working === undefined) throw invalid("args", "kanban: the board has no In progress column");
						const now = epochNow();
						return {
							...before,
							status: working.id,
							order: orderAtEnd(cards, working.id),
							autoStart: false,
							problem: null,
							turnEnded: undefined,
							progress: "Queued",
							progressAt: now,
							job: { kind: "start", step: "queued", since: now },
							updatedAt: now,
						};
					};
					// The queue is filled from Backlog alone, so a stopped or failed card waits there: left in its working
					// column it would say Queued and never start.
					const queue = (before: Card, cards: readonly Card[]): Card => {
						const backlog = targetStatus(statuses, undefined);
						return {
							...before,
							status: backlog.id,
							order: before.status === backlog.id ? before.order : orderAtEnd(cards, backlog.id),
							autoStart: true,
							problem: null,
							progress: "Queued",
							progressAt: null,
							updatedAt: epochNow(),
						};
					};
					return change(id, start, ctx, { atOnce: config.atOnce, full: queue });
				},

				stop: async ({ card: id }, ctx) => {
					let stopped: SessionId | null = null;
					const saved = await change(
						id,
						(before) => {
							stopped = before.session;
							return {
								...before,
								...stoppedNow(before),
								autoStart: false,
								problem: null,
								updatedAt: epochNow(),
							};
						},
						ctx,
					);
					await stopRun(stopped, ctx);
					return saved;
				},

				progress: ({ card: id, text }, ctx) =>
					change(
						id,
						(before) => {
							if (caller.kind !== "agent" || before.session !== caller.session) {
								throw forbidden("kanban: only the card's own agent may report progress");
							}
							const at = epochNow();
							return { ...before, progress: text.trim().slice(0, 200), progressAt: at, updatedAt: at };
						},
						ctx,
					),

				block: ({ card: id, blockedBy }, ctx) =>
					change(
						id,
						(before, cards) => {
							if (caller.kind !== "agent" || before.session !== caller.session) {
								throw forbidden("kanban: only the card's own agent may block its card");
							}
							const wanted = checkBlockers(cards, id, [...before.blockedBy, ...blockedBy]);
							if (wanted.length > 50) {
								throw invalid(
									"args",
									"kanban: a card waits for at most 50 others; move the rest to another card",
								);
							}
							return { ...before, blockedBy: wanted, updatedAt: epochNow() };
						},
						ctx,
					),

				ready: async ({ card: id, summary, tests, request }, ctx) => {
					const { statuses } = await boardRow(ctx);
					const author = authorOf(ctx);
					// An older offer's row goes first: read with the card back in Review, its request, taken back by now, would
					// send the card to work again.
					const older = (await store.reviews({}, ctx)).find((row) => row.board === board && row.card === id);
					if (older !== undefined && older.request !== request) {
						await store.removeReview({ board, card: id, request: older.request }, ctx);
					}
					const saved = await change(
						id,
						(before, cards) => {
							if (caller.kind !== "agent" || before.session !== caller.session) {
								throw forbidden("kanban: only the card's own agent may offer it for review");
							}
							if (stageOf(statuses, before.status) !== "working") {
								throw invalid("args", "kanban: only a working card can be offered for review");
							}
							const review = statuses.find((status) => status.stage === "review");
							if (review === undefined) throw invalid("args", "kanban: the board has no Review column");
							const at = epochNow();
							return {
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
							};
						},
						ctx,
					);
					await store.addReview({ board, card: id, request, summary, tests }, ctx);
					return saved;
				},

				finish: async ({ card: id, summary }, ctx) => {
					const { statuses } = await boardRow(ctx);
					return change(
						id,
						(before) => {
							if (caller.kind !== "agent" || before.session !== caller.session) {
								throw forbidden("kanban: only the card's own agent may finish it");
							}
							if (stageOf(statuses, before.status) !== "working") {
								throw invalid("args", "kanban: only a working card can finish");
							}
							if (before.job !== null) throw invalid("args", "kanban: the card is busy");
							return {
								...before,
								job: { kind: "finish", step: "queued", since: epochNow() },
								finishSummary: summary,
								problem: null,
								updatedAt: epochNow(),
							};
						},
						ctx,
					);
				},

				reviews: async (_args, ctx) => {
					const { statuses } = await boardRow(ctx);
					// A card out of Review keeps its row until its request is taken back; it waits for nobody.
					const waiting = new Set(
						(await store.cardsNow({ board }, ctx))
							.filter((card) => !card.archived && stageOf(statuses, card.status) === "review")
							.map((card) => card.id),
					);
					const rows = await store.reviews({}, ctx);
					return rows.filter((row) => row.board === board && waiting.has(row.card)).reverse();
				},
				land: async ({ card: id, publish }, ctx) => {
					const row = await boardRow(ctx);
					// Checked here and not in the tool: whoever is no person lands only where the board says agents may, and
					// only work that was offered for review.
					if (caller.kind !== "person") {
						if (publish !== undefined) {
							throw invalid(
								"args",
								"kanban: an agent lands as the board is set; only a person chooses for one card",
							);
						}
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
							async (root) => (await root.get(KanbanWork, {})).land({ board, card: id, publish }, root),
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

				branches: async (_args, ctx) => {
					await boardRow(ctx);
					return runtime.value.host.root(
						async (root) => (await root.get(KanbanWork, {})).branches({ board }, root),
						ctx,
					);
				},

				configure: async (change: ConfigChange, ctx) => {
					await boardRow(ctx);
					const worktrees = change.worktrees?.trim();
					if (worktrees !== undefined && worktrees === "")
						throw invalid("args", "kanban: the worktree folder cannot be empty");
					if (change.agentsLand === true && caller.kind !== "person") {
						throw invalid("args", "kanban: only a person may let agents land work");
					}
					// Every field the change names is merged; a field left out stays as it was.
					const named = {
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
					const saved = await store.putBoard({ board, change: named }, ctx);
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
