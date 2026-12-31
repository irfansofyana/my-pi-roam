// The Kanban store: boards and their cards as Durable rows. The store checks no caller; the board kind checks the
// caller's ticks and writes through these transactions. Board settings and statuses live on the board row; each
// card's full value lives in its row with a revision for later optimistic edits.

import {
	arr,
	bool,
	type Ctx,
	EpochMs,
	eq,
	evolveTable,
	type FacetHost,
	int,
	invalid,
	json,
	method,
	nul,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	Attachment,
	Author,
	BoardId,
	Card,
	CardId,
	CardV1,
	CardV2,
	CardV3,
	CardV4,
	CardV5,
	Config,
	ConfigChange,
	ConfigV1,
	ConfigV2,
	ConfigV3,
	ConfigV4,
	FIRST_CONFIG,
	FIRST_STATUSES,
	Status,
} from "./contract.ts";
import { kanbanPlugin } from "./plugin.ts";
import { holdsSlot } from "./rules.ts";

const BoardColumn = str<BoardId>();
const CardColumn = str<CardId>();

/** The settings' frozen shapes, as types, for the migrations that read older cells. */
type ConfigV2Value = Static<typeof ConfigV2>;
type ConfigV3Value = Static<typeof ConfigV3>;
type ConfigV4Value = Static<typeof ConfigV4>;

/** A board's row. */
export const StoredBoard = obj({
	board: BoardId,
	workspace: WorkspaceId,
	owner: PersonId,
	config: Config,
	statuses: arr(Status),
	numbered: int({ min: 0 }),
	/** The board's steward session, once one has been made. */
	steward: opt(str()),
	/** When the steward was last woken. */
	stewardAt: opt(int()),
});
export type StoredBoard = Static<typeof StoredBoard>;

/** A card's row: its board/card key, revision and full body. */
export const StoredCard = obj({
	board: BoardId,
	card: CardId,
	rev: int({ min: 1 }),
	body: Card,
});
export type StoredCard = Static<typeof StoredCard>;

/**
 * Boards at version 5: the settings grew `steward`, `publish` grew a pull-request option, then `agentsLand` arrived, so
 * the `config` column walked versions 2 to 5, each older shape kept in the table's history, and steward fields arrived as columns.
 */
const Boards = evolveTable(
	evolveTable(
		evolveTable(
			evolveTable(
				kanbanPlugin.table("boards", {
					version: 1,
					columns: {
						board: BoardColumn,
						workspace: WorkspaceId,
						owner: PersonId,
						config: json(ConfigV1, { version: 1 }),
						statuses: json(arr(Status), { version: 1 }),
						numbered: int(),
					},
					key: ["board"],
					indexes: { by_workspace: ["workspace", "board"] },
				}),
				(edit) =>
					edit.json(
						"config",
						json(ConfigV2, {
							version: 2,
							// A cell written before the settings grew shape, checks and publish reads with their defaults.
							migrate: (old) => {
								const base = old as Record<string, unknown>;
								return {
									...base,
									shape: (base.shape as ConfigV2Value["shape"] | undefined) ?? "squash",
									checks: (base.checks as string[] | undefined) ?? [],
									publish: (base.publish as ConfigV2Value["publish"] | undefined) ?? "local",
								} as ConfigV2Value;
							},
						}),
					),
			),
			(edit) =>
				edit
					.json(
						"config",
						json(ConfigV3, {
							version: 3,
							// A cell written before the steward reads with none: an agent that acts must be a choice.
							migrate: (old) => {
								const base = old as Record<string, unknown>;
								return { ...base, steward: (base.steward as boolean | undefined) ?? false } as ConfigV3Value;
							},
						}),
					)
					.add("steward", opt(str()))
					.add("stewardAt", opt(int())),
		),
		(edit) =>
			edit.json(
				"config",
				json(ConfigV4, {
					version: 4,
					// The shape did not change from 3; `publish` gained a value, which an older cell never holds.
					migrate: (old) => old as never,
				}),
			),
	),
	(edit) =>
		edit.json(
			"config",
			json(Config, {
				version: 5,
				// A board made before the choice existed keeps landing with people until one of them says otherwise.
				migrate: (old) => ({ ...(old as ConfigV4Value), agentsLand: false }),
			}),
		),
);

const Reviews = kanbanPlugin.table("reviews", {
	version: 1,
	columns: { board: BoardColumn, card: CardColumn, request: str(), summary: str(), tests: str() },
	key: ["board", "card"],
});

/** The proposals whose cards were made, by their request, with those cards: accepted again, they are not made twice. */
const Proposals = kanbanPlugin.table("proposals", {
	version: 1,
	columns: { board: BoardColumn, request: str(), cards: json(arr(CardId), { version: 1 }) },
	key: ["board", "request"],
});

/**
 * Cards at version 6: `progressAt` joined the card, then `oldSessions`, a comment's files, `turnEnded` and `base`, so its
 * JSON column moved to versions 2 to 6 and the table evolves with a recorded step for each. A table's definition is never edited
 * in place, nor is a shape it is made of (`CommentV1`): chord fingerprints it on first apply and refuses a different
 * definition at the same version.
 */
const Cards = evolveTable(
	evolveTable(
		evolveTable(
			evolveTable(
				evolveTable(
					kanbanPlugin.table("cards", {
						version: 1,
						columns: {
							board: BoardColumn,
							card: CardColumn,
							rev: int(),
							session: str(),
							status: str(),
							body: json(CardV1, { version: 1 }),
						},
						key: ["board", "card"],
						indexes: {
							by_session: ["session", "board", "card"],
							by_status: ["board", "status", "card"],
						},
					}),
					(edit) =>
						edit.json("body", {
							...json(CardV2, {
								version: 2,
								// A body written before the progress line carried its time reads as never having written one.
								migrate: (old) => {
									const base = old as Record<string, unknown>;
									return {
										...base,
										progressAt: (base.progressAt as Card["progressAt"] | undefined) ?? null,
									} as Static<typeof CardV2>;
								},
							}),
						}),
				),
				(edit) =>
					edit.json("body", {
						// A card written before it kept them let go of none it knows.
						...json(CardV3, { version: 3, migrate: (old) => old as Static<typeof CardV3> }),
					}),
			),
			// A comment written before it could bring files brought none.
			(edit) => edit.json("body", json(CardV4, { version: 4, migrate: (old) => old as Static<typeof CardV4> })),
		),
		// Whether its agent rests is read from the session again at the engine's next pass.
		(edit) => edit.json("body", json(CardV5, { version: 5, migrate: (old) => old as Static<typeof CardV5> })),
	),
	// A card written before it could name a branch starts from the board's.
	(edit) => edit.json("body", json(Card, { version: 6, migrate: (old) => old as Card })),
);

/** A file on a card: its details, one row per file; its bytes live in `AttachmentParts`. */
const AttachmentRows = kanbanPlugin.table("attachments", {
	version: 1,
	columns: {
		board: BoardColumn,
		attachment: str(),
		card: CardColumn,
		name: str(),
		type: str(),
		size: int(),
		checksum: str(),
		parts: int(),
		createdAt: EpochMs,
		author: json(Author, { version: 1 }),
	},
	key: ["board", "attachment"],
	indexes: { by_card: ["board", "card", "attachment"] },
});

/** One part of a file's bytes, base64: written once, read whole. */
const AttachmentParts = kanbanPlugin.table("attachment-parts", {
	version: 1,
	columns: { board: BoardColumn, attachment: str(), part: int(), data: str() },
	key: ["board", "attachment", "part"],
});

/** The plugin's store: live board/card queries and transactions writing rows. */
export const KanbanStore = kanbanPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		boards: queries(StoredBoard, {
			all: obj({}),
			one: obj({ board: BoardId }),
		}),
		cards: queries(StoredCard, {
			ofBoard: obj({ board: BoardId }),
			one: obj({ board: BoardId, card: CardId }),
			all: obj({}),
		}),
		addBoard: method(
			obj({
				board: BoardId,
				workspace: WorkspaceId,
				owner: PersonId,
				config: opt(Config),
				statuses: opt(arr(Status)),
			}),
			bool(),
		),
		/** Changes the settings named in `change`, on the settings as they are then. */
		putBoard: method(obj({ board: BoardId, change: ConfigChange }), StoredBoard),
		seedBoard: method(
			obj({ board: BoardId, workspace: WorkspaceId, owner: PersonId, config: Config, statuses: arr(Status) }),
			StoredBoard,
		),
		removeBoard: method(obj({ board: BoardId }), nul()),
		setSteward: method(obj({ board: BoardId, session: opt(str()), at: opt(int()) }), nul()),
		board: method(obj({ board: BoardId }), union([StoredBoard, nul()])),
		card: method(obj({ board: BoardId, card: CardId }), union([StoredCard, nul()])),
		cardsNow: method(obj({ board: BoardId }), arr(Card)),
		allBoards: method(obj({}), arr(StoredBoard)),
		allCards: method(obj({}), arr(StoredCard)),
		addCard: method(obj({ board: BoardId, body: Card }), StoredCard),
		/** Adds a proposal's cards, all or none; the cards it added before when `request` was accepted already. */
		addProposed: method(obj({ board: BoardId, request: str(), bodies: arr(Card) }), arr(Card)),
		beginAttachment: method(
			obj({
				board: BoardId,
				attachment: str(),
				card: CardId,
				name: str(),
				type: str(),
				size: int(),
				checksum: str(),
				parts: int(),
				max: int({ min: 1 }),
				createdAt: EpochMs,
				author: Author,
			}),
			nul(),
		),
		putAttachmentPart: method(obj({ board: BoardId, attachment: str(), part: int(), data: str() }), nul()),
		attachmentsOf: method(obj({ board: BoardId, card: CardId }), arr(Attachment)),
		attachment: method(obj({ board: BoardId, attachment: str() }), union([Attachment, nul()])),
		attachmentPart: method(obj({ board: BoardId, attachment: str(), part: int() }), str()),
		dropAttachment: method(obj({ board: BoardId, attachment: str() }), nul()),
		/**
		 * Writes a card, refused when it is no longer at `expectedRev`. With `slot`, `body` takes one of the board's
		 * `atOnce` places; when none is free, `full` is written instead. Change a card with `changeCard`, never with this.
		 */
		putCard: method(
			obj({
				board: BoardId,
				card: CardId,
				body: Card,
				expectedRev: opt(int({ min: 1 })),
				slot: opt(obj({ atOnce: int({ min: 1 }), full: Card })),
			}),
			StoredCard,
		),
		addReview: method(obj({ board: BoardId, card: CardId, request: str(), summary: str(), tests: str() }), nul()),
		reviews: method(
			obj({}),
			arr(obj({ board: BoardId, card: CardId, request: str(), summary: str(), tests: str() })),
		),
		/** Drops the card's review row, only while it is still `request`'s: one offered since stays. */
		removeReview: method(obj({ board: BoardId, card: CardId, request: str() }), nul()),
	},
});
export type Store = import("@earendil-works/pi-roam/v1").Reference<typeof KanbanStore>;

/**
 * Changes a card: `change` is given the card as it stands and answers how it should be, or `undefined` to leave it. When
 * someone else wrote the card meanwhile it is asked again with theirs, so no write undoes another; it must do nothing
 * but answer. With `slot`, see `putCard`. Answers the card, or `null` when there is none.
 */
export async function changeCard(
	store: Store,
	at: { readonly board: BoardId; readonly card: CardId },
	change: (card: Card) => Card | undefined | Promise<Card | undefined>,
	ctx: Ctx<PiRoamPrincipal>,
	slot?: { readonly atOnce: number; readonly full: (card: Card) => Card | Promise<Card> },
): Promise<Card | null> {
	const { board, card } = at;
	for (;;) {
		const row = await store.card({ board, card }, ctx);
		if (row === null) return null;
		const body = await change(row.body);
		if (body === undefined) return row.body;
		const taking = slot === undefined ? {} : { slot: { atOnce: slot.atOnce, full: await slot.full(row.body) } };
		try {
			return (await store.putCard({ board, card, body, expectedRev: row.rev, ...taking }, ctx)).body;
		} catch (error) {
			const now = await store.card({ board, card }, ctx);
			if (now === null || now.rev === row.rev) throw error;
		}
	}
}

/** Serves the store's queries and transactions on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(KanbanStore, (_params, self) => {
		const boards = self.table(Boards);
		const cards = self.table(Cards);
		const reviews = self.table(Reviews);
		const proposals = self.table(Proposals);
		const attachmentRows = self.table(AttachmentRows);
		const attachmentParts = self.table(AttachmentParts);
		return {
			boards: self.queries(
				boards,
				{ map: (row) => ({ ...row }), reads: ["board", "workspace", "owner", "config", "statuses", "numbered"] },
				{
					all: (_args: Record<string, never>) => query(Boards),
					one: ({ board }: { board: BoardId }) => query(Boards).where((row) => eq(row.board, board)),
				},
			),
			cards: self.queries(
				cards,
				{
					map: ({ board, card, rev, body }) => ({ board, card, rev, body }),
					reads: ["board", "card", "rev", "body"],
				},
				{
					ofBoard: ({ board }: { board: BoardId }) => query(Cards).where((row) => eq(row.board, board)),
					one: ({ board, card }: { board: BoardId; card: CardId }) =>
						query(Cards).where((row) => eq(row.board, board) && eq(row.card, card)),
					all: (_args: Record<string, never>) => query(Cards),
				},
			),
			addBoard: ({ board, workspace, owner, config, statuses }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(boards, { board })) !== undefined) return true;
					for await (const row of tx.rows(boards, query(Boards))) if (row.workspace === workspace) return false;
					tx.put(boards, {
						board,
						workspace,
						owner,
						config: config ?? FIRST_CONFIG,
						statuses: statuses ?? [...FIRST_STATUSES],
						numbered: 0,
					});
					return true;
				}, ctx),
			seedBoard: ({ board, workspace, owner, config, statuses }, ctx) =>
				self.tx(async (tx) => {
					// A thing may outlive its row (a reset removes rows, not things); the first reader heals it.
					const kept = await tx.get(boards, { board });
					if (kept !== undefined) return { ...kept };
					const row = { board, workspace, owner, config, statuses, numbered: 0 };
					tx.put(boards, row);
					return { ...row };
				}, ctx),
			putBoard: ({ board, change }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(boards, { board });
					if (row === undefined) throw new Error(`kanban: no board ${board}`);
					const config = { ...row.config, ...change };
					tx.update(boards, { board }, { config });
					return { ...row, config };
				}, ctx),
			setSteward: ({ board, session, at }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(boards, { board });
					if (row === undefined) throw new Error(`kanban: no board ${board}`);
					tx.put(boards, {
						...row,
						steward: session ?? row.steward,
						stewardAt: at ?? row.stewardAt,
					});
					return null;
				}, ctx),
			removeBoard: ({ board }, ctx) =>
				self.tx(async (tx) => {
					// Everything the board kept goes with it, its files' bytes included, so nothing is left orphaned.
					tx.delete(boards, { board });
					tx.deleteWhere(cards, (row) => eq(row.board, board));
					tx.deleteWhere(reviews, (row) => eq(row.board, board));
					tx.deleteWhere(proposals, (row) => eq(row.board, board));
					tx.deleteWhere(attachmentParts, (row) => eq(row.board, board));
					tx.deleteWhere(attachmentRows, (row) => eq(row.board, board));
					return null;
				}, ctx),
			board: ({ board }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(boards, { board });
					return row === undefined ? null : { ...row };
				}, ctx),
			card: ({ board, card }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(cards, { board, card });
					return row === undefined ? null : { board, card, rev: row.rev, body: row.body };
				}, ctx),
			cardsNow: ({ board }, ctx) =>
				self.tx(async (tx) => {
					const all: Card[] = [];
					for await (const row of tx.rows(
						cards,
						query(Cards).where((one) => eq(one.board, board)),
					))
						all.push(row.body);
					return all;
				}, ctx),
			allBoards: (_args, ctx) =>
				self.tx(async (tx) => {
					const all: StoredBoard[] = [];
					for await (const row of tx.rows(boards, query(Boards))) all.push({ ...row });
					return all;
				}, ctx),
			allCards: (_args, ctx) =>
				self.tx(async (tx) => {
					const all: StoredCard[] = [];
					for await (const row of tx.rows(cards, query(Cards)))
						all.push({ board: row.board, card: row.card, rev: row.rev, body: row.body });
					return all;
				}, ctx),
			addProposed: ({ board, request, bodies }, ctx) =>
				self.tx(async (tx) => {
					const before = await tx.get(proposals, { board, request });
					if (before !== undefined) {
						const rows = await Promise.all(before.cards.map((card) => tx.get(cards, { board, card })));
						return rows.flatMap((row) => (row === undefined ? [] : [row.body]));
					}
					const row = await tx.get(boards, { board });
					if (row === undefined) throw new Error(`kanban: no board ${board}`);
					const made = bodies.map((body, at) => ({ ...body, number: row.numbered + 1 + at }));
					tx.update(boards, { board }, { numbered: row.numbered + made.length });
					for (const body of made)
						tx.put(cards, { board, card: body.id, rev: 1, session: "", status: body.status, body });
					tx.put(proposals, { board, request, cards: made.map((body) => body.id) });
					return made;
				}, ctx),
			addCard: ({ board, body }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(boards, { board });
					if (row === undefined) throw new Error(`kanban: no board ${board}`);
					const next = { ...body, number: row.numbered + 1 };
					tx.update(boards, { board }, { numbered: next.number });
					const stored = { board, card: next.id, rev: 1, body: next };
					tx.put(cards, {
						board,
						card: next.id,
						rev: 1,
						session: next.session ?? "",
						status: next.status,
						body: next,
					});
					return stored;
				}, ctx),
			addReview: ({ board, card, request, summary, tests }, ctx) =>
				self.tx(async (tx) => {
					tx.put(reviews, { board, card, request, summary, tests });
					return null;
				}, ctx),
			reviews: (_args, ctx) =>
				self.tx(async (tx) => {
					const all: { board: BoardId; card: CardId; request: string; summary: string; tests: string }[] = [];
					for await (const row of tx.rows(reviews, query(Reviews))) all.push({ ...row });
					return all;
				}, ctx),
			removeReview: ({ board, card, request }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(reviews, { board, card }))?.request === request) tx.delete(reviews, { board, card });
					return null;
				}, ctx),
			beginAttachment: (
				{ board, attachment, card, name, type, size, checksum, parts, max, createdAt, author },
				ctx,
			) =>
				self.tx(async (tx) => {
					// The card's file count is read and the row written in one transaction: two uploads racing for the
					// last place cannot both get it.
					let kept = 0;
					const rows = query(AttachmentRows).where((row) => eq(row.board, board));
					for await (const row of tx.rows(attachmentRows, rows)) if (row.card === card) kept += 1;
					if (kept >= max) throw invalid("args", `kanban: a card keeps at most ${max} files`);
					tx.put(attachmentRows, {
						board,
						attachment,
						card,
						name,
						type,
						size,
						checksum,
						parts,
						createdAt,
						author,
					});
					return null;
				}, ctx),
			putAttachmentPart: ({ board, attachment, part, data }, ctx) =>
				self.tx(async (tx) => {
					tx.put(attachmentParts, { board, attachment, part, data });
					return null;
				}, ctx),
			attachmentsOf: ({ board, card }, ctx) =>
				self.tx(async (tx) => {
					const all: Attachment[] = [];
					const rows = query(AttachmentRows).where((row) => eq(row.board, board));
					for await (const row of tx.rows(attachmentRows, rows)) if (row.card === card) all.push({ ...row });
					return all.sort((left, right) => left.createdAt - right.createdAt);
				}, ctx),
			attachment: async ({ board, attachment }, ctx) => {
				const row = await self.tx(async (tx) => tx.get(attachmentRows, { board, attachment }), ctx);
				return row === undefined ? null : { ...row };
			},
			attachmentPart: ({ board, attachment, part }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(attachmentParts, { board, attachment, part });
					if (row === undefined) throw new Error(`kanban: no part ${part} of attachment ${attachment}`);
					return row.data;
				}, ctx),
			dropAttachment: async ({ board, attachment }, ctx) => {
				// One transaction for both tables, scoped to the board: a half-drop would leave a file listed without
				// its bytes, and another board's file must never be touched.
				await self.tx(async (tx) => {
					tx.deleteWhere(attachmentParts, (row) => eq(row.board, board) && eq(row.attachment, attachment));
					tx.delete(attachmentRows, { board, attachment });
					return null;
				}, ctx);
				return null;
			},
			putCard: ({ board, card, body: wanted, expectedRev, slot }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(cards, { board, card });
					if (row === undefined) throw new Error(`kanban: no card ${card} on board ${board}`);
					// A write that names the revision it read is refused when someone else wrote in between, so a slow
					// step (a landing, a setup) cannot quietly undo a comment or an edit.
					if (expectedRev !== undefined && row.rev !== expectedRev) {
						throw invalid("args", `kanban: card ${card} changed while this was read`);
					}
					let body = wanted;
					if (slot !== undefined) {
						// Counted in the write's own transaction: two cards started at once can't both take the last place.
						const statuses = (await tx.get(boards, { board }))?.statuses ?? [];
						let held = 0;
						const others = query(Cards).where((one) => eq(one.board, board));
						for await (const one of tx.rows(cards, others)) {
							if (one.card !== card && holdsSlot(one.body, statuses)) held += 1;
						}
						if (held >= slot.atOnce) body = slot.full;
					}
					const stored = { board, card, rev: row.rev + 1, body };
					tx.update(
						cards,
						{ board, card },
						{
							rev: stored.rev,
							body,
							session: body.session ?? "",
							status: body.status,
						},
					);
					return stored;
				}, ctx),
		};
	});
}
