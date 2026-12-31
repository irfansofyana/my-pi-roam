// The Kanban plugin on a session's worker: the board kind's tools. Any session that holds a board thing (a project's
// session, or one in a place below it) may list, read, create, edit, move and comment on cards with the ticks the
// things layer grants it. A board id comes from the workspace things tools or from `make`.

import {
	arr,
	bool,
	defineFacet,
	EpochMs,
	int,
	lit,
	obj,
	opt,
	str,
	until,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	makeAsAgents,
	type SessionObjects,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	BoardId,
	BoardKind,
	Card,
	type CardChange,
	CardId,
	type CommentCard,
	Label,
	type MoveCard,
	type NewCard,
	PROPOSAL_MAX,
	Proposal,
	ProposedCard,
	Review,
	Stage,
	StatusId,
} from "./contract.ts";
import { serveOfferKeeper, withdrawOffers } from "./offers-worker.ts";
import { sizeWords, stageOf } from "./rules.ts";

/** Where a board id comes from, as the tool descriptions say. */
const BOARD_FROM = '`board` from `pi__things__workspace__things({ kind: "kanban__board" })` or a `make` answer';

/** A compact card row in `cards`, without descriptions or comment bodies. */
const CardRow = obj({
	id: CardId,
	number: int({ min: 1 }),
	title: str(),
	status: StatusId,
	stage: Stage,
	labels: arr(Label),
	blockedBy: arr(CardId),
	archived: bool(),
	updatedAt: EpochMs,
});

const BOARD_ARG = { board: BoardId } as const;

/** `make`: a board in the session's place or at `workspace`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			"Makes an empty Kanban board in your session's place, or in `workspace` (a workspace id from " +
			"`pi__things__workspace__workspaces`). Answers `{ board }`.",
		parameters: obj({ workspace: opt(WorkspaceId), name: str({ min: 1, max: 200 }) }),
		structuredOutputSchema: obj({ board: BoardId }),
		execute: async ({ workspace, name }, _api, context) =>
			answered({
				board: await chord((ctx) => makeAsAgents(here, workspace, BoardKind, { name, input: {} }, ctx), context),
			}),
	});
}

/** `cards`: the board's cards, compact rows. */
function cards() {
	return defineTool({
		name: "cards",
		description:
			`Lists the cards of a board (${BOARD_FROM}), oldest first in each column's order. Archived cards are left ` +
			"out unless `includeArchived` is true. Answers `{ cards }`.",
		parameters: obj({ ...BOARD_ARG, includeArchived: opt(bool()) }),
		structuredOutputSchema: obj({ cards: arr(CardRow) }),
		replay: "safe",
		execute: async ({ board, includeArchived }, _api, context) =>
			answered({
				cards: await chord(async (ctx) => {
					const held = await getThingWith(BoardKind, board, "read", ctx);
					const [all, statuses] = await Promise.all([
						until(held.cards, () => true, ctx),
						until(held.statuses, () => true, ctx),
					]);
					return all
						.filter((card) => includeArchived === true || !card.archived)
						.map((card) => ({
							id: card.id,
							number: card.number,
							title: card.title,
							status: card.status,
							stage: stageOf(statuses, card.status) ?? ("backlog" as const),
							labels: card.labels,
							blockedBy: card.blockedBy,
							archived: card.archived,
							updatedAt: card.updatedAt,
						}));
				}, context),
			}),
	});
}

/** `card`: one card with its description and comments. */
function card() {
	return defineTool({
		name: "card",
		description: `Reads one card (${BOARD_FROM}; \`card\` from \`cards\` or \`create\`). Answers the card.`,
		parameters: obj({ ...BOARD_ARG, card: CardId }),
		structuredOutputSchema: Card,
		replay: "safe",
		execute: async ({ board, card: wanted }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const held = await getThingWith(BoardKind, board, "read", ctx);
					const all = await until(held.cards, () => true, ctx);
					const found = all.find((each) => each.id === wanted);
					if (found === undefined) throw new Error(`kanban: no card ${wanted} on this board`);
					return found;
				}, context),
			),
	});
}

/** The most text one `file` answer carries; a longer file is cut there. */
const FILE_TEXT_MAX = 50 * 1024;

/** The largest picture `file` answers with, as the files plugin's mentions. */
const FILE_IMAGE_MAX = 20 * 1024 * 1024;

/** A picture as a tool's structured output carries it: what code mode's `image()` shows. */
const Picture = obj({ type: lit("image"), data: str(), mimeType: str() });

/** The type of the picture `bytes` start as: a model refuses one named otherwise, so its name is not trusted. */
function pictureType(bytes: Buffer): string | undefined {
	if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
	if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
	const head = bytes.subarray(0, 12).toString("latin1");
	if (head.startsWith("GIF87a") || head.startsWith("GIF89a")) return "image/gif";
	return head.startsWith("RIFF") && head.endsWith("WEBP") ? "image/webp" : undefined;
}

/** `files`: what a card carries. */
function files() {
	return defineTool({
		name: "files",
		description:
			`Lists the files people put on a card or its comments (${BOARD_FROM}). A comment names its own in \`files\`. ` +
			"Answers `{ files: [{ file, name, type, size }] }`; open one with `file`.",
		parameters: obj({ ...BOARD_ARG, card: CardId }),
		structuredOutputSchema: obj({ files: arr(obj({ file: str(), name: str(), type: str(), size: int() })) }),
		replay: "safe",
		execute: async ({ board, card }, _api, context) =>
			answered({
				files: await chord(async (ctx) => {
					const held = await getThingWith(BoardKind, board, "read", ctx);
					return (await held.attachments({ card }, ctx)).map(({ attachment, name, type, size }) => ({
						file: attachment,
						name,
						type,
						size,
					}));
				}, context),
			}),
	});
}

/** `file`: one of a card's files, a picture as a picture and text as text. */
function file() {
	return defineTool({
		name: "file",
		description:
			`Opens a file on a card (${BOARD_FROM}; \`file\` from \`files\`, a comment's \`files\` or the message that named ` +
			"it). A picture (PNG, JPEG, GIF, WebP) comes as `image`: in a script, show it with `image(answer.image)`. Text " +
			"comes as `text`, its first 50 KiB (`cut` when there was more). Other files are refused.",
		parameters: obj({ ...BOARD_ARG, card: CardId, file: str({ min: 1, max: 64 }) }),
		structuredOutputSchema: obj({ name: str(), image: opt(Picture), text: opt(str()), cut: opt(bool()) }),
		replay: "safe",
		execute: async ({ board, card, file: wanted }, _api, context) => {
			const { name, bytes } = await chord(async (ctx) => {
				const held = await getThingWith(BoardKind, board, "read", ctx);
				const found = (await held.attachments({ card }, ctx)).find((each) => each.attachment === wanted);
				if (found === undefined) throw new Error("kanban: this card has no such file; list them with `files`");
				if (found.size > FILE_IMAGE_MAX) {
					throw new Error(`kanban: ${found.name} is ${sizeWords(found.size)}, too large to open here`);
				}
				const parts: Buffer[] = [];
				for (let part = 0; part < found.parts; part += 1) {
					parts.push(Buffer.from(await held.attachmentPart({ attachment: wanted, part }, ctx), "base64"));
				}
				return { name: found.name, bytes: Buffer.concat(parts) };
			}, context);
			const mimeType = pictureType(bytes);
			if (mimeType !== undefined) {
				const image = { type: "image" as const, data: bytes.toString("base64"), mimeType };
				return {
					output: [image, { type: "text" as const, text: JSON.stringify({ name }) }],
					structuredOutput: { name, image },
				};
			}
			if (bytes.includes(0)) throw new Error(`kanban: ${name} is neither a picture nor text`);
			const cut = bytes.byteLength > FILE_TEXT_MAX;
			return answered({ name, text: bytes.subarray(0, FILE_TEXT_MAX).toString("utf8"), ...(cut ? { cut } : {}) });
		},
	});
}

/** `propose`: cards a person picks from before any is made. */
function propose() {
	return defineTool({
		name: "propose",
		description:
			`Proposes 1 to ${PROPOSAL_MAX} new cards for a board (${BOARD_FROM}) in a card in the chat, where the person ` +
			"keeps the ones they want: nothing is made until they answer, and you are told when they did. Use it when you " +
			"broke work down yourself; use `create` for cards the person asked for. Answers `{ request }`.",
		parameters: obj({ ...BOARD_ARG, cards: arr(ProposedCard, { min: 1, max: PROPOSAL_MAX }) }),
		structuredOutputSchema: obj({ request: str() }),
		execute: async ({ board, cards }, _api, context) => {
			// Refused here for a board the agents may not write: a person would otherwise answer for nothing.
			await chord(async (ctx) => void (await getThingWith(BoardKind, board, "write", ctx)), context);
			const why = "The agent proposes cards for a Kanban board.";
			const { request } = await raiseAsAgents(Proposal, { input: { board, cards }, why }, context);
			return answered({ request });
		},
	});
}

/** `create`: one card on the board. */
function create() {
	return defineTool({
		name: "create",
		description:
			`Makes a card on a board (${BOARD_FROM}). \`title\` is required; \`description\`, \`labels\`, \`blockedBy\` ` +
			"(card ids), `status` (column id) and `base` (the branch it starts from and lands on, in place of the board's: " +
			"for work on top of a feature branch) are optional. Answers the new card.",
		parameters: obj({
			...BOARD_ARG,
			title: str({ min: 1, max: 200 }),
			description: opt(str({ max: 20_000 })),
			labels: opt(arr(Label, { max: 20 })),
			blockedBy: opt(arr(CardId, { max: 50 })),
			status: opt(StatusId),
			base: opt(str({ max: 200 })),
		}),
		structuredOutputSchema: Card,
		execute: async ({ board, ...input }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const held = await getThingWith(BoardKind, board, "write", ctx);
					return await held.create(input as NewCard, ctx);
				}, context),
			),
	});
}

/** `edit`: change fields of a card. */
function edit() {
	return defineTool({
		name: "edit",
		description:
			`Changes a card's title, description, labels, blockers or \`base\`, the branch it starts from and lands on ` +
			`(${BOARD_FROM}; fields left out stay, an empty \`base\` is the board's). Answers the updated card.`,
		parameters: obj({
			...BOARD_ARG,
			card: CardId,
			title: opt(str({ min: 1, max: 200 })),
			description: opt(str({ max: 20_000 })),
			labels: opt(arr(Label, { max: 20 })),
			blockedBy: opt(arr(CardId, { max: 50 })),
			base: opt(str({ max: 200 })),
		}),
		structuredOutputSchema: Card,
		execute: async ({ board, ...change }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const held = await getThingWith(BoardKind, board, "write", ctx);
					return await held.edit(change as CardChange, ctx);
				}, context),
			),
	});
}

/** `move`: move a card to another column. */
function move() {
	return defineTool({
		name: "move",
		description:
			`Moves a card to another column at the end (${BOARD_FROM}; \`status\` is a column id from the board or ` +
			"`cards`). Refused while the card waits for an unfinished blocker, and for Done once it was worked on: that takes `ready` " +
			"or `finish`. Answers the updated card.",
		parameters: obj({ ...BOARD_ARG, card: CardId, status: StatusId }),
		structuredOutputSchema: Card,
		execute: async ({ board, card: id, status }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const held = await getThingWith(BoardKind, board, "write", ctx);
					return await held.move({ card: id, status } as MoveCard, ctx);
				}, context),
			),
	});
}

/** `comment`: add a comment to a card. */
function comment() {
	return defineTool({
		name: "comment",
		description: `Adds a comment to a card (${BOARD_FROM}). Answers the updated card.`,
		parameters: obj({ ...BOARD_ARG, card: CardId, text: str({ min: 1, max: 8_000 }) }),
		structuredOutputSchema: Card,
		execute: async ({ board, card: id, text }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const held = await getThingWith(BoardKind, board, "write", ctx);
					return await held.comment({ card: id, text } as CommentCard, ctx);
				}, context),
			),
	});
}

/** `note`: a note on one line of the card's diff, kept with the card's comments. */
function note() {
	return defineTool({
		name: "note",
		description: `Puts a note on a file's line for a person reviewing the card, kept with its comments as \`path:line — text\` (${BOARD_FROM}). Answers \`{}\`.`,
		parameters: obj({
			...BOARD_ARG,
			card: CardId,
			path: str({ min: 1, max: 2_000 }),
			line: int({ min: 1 }),
			text: str({ min: 1, max: 4_000 }),
		}),
		structuredOutputSchema: obj({}),
		execute: async ({ board, card, path, line, text }, _api, context) => {
			await chord(
				async (ctx) =>
					(await getThingWith(BoardKind, board, "write", ctx)).comment(
						{ card, text: `${path}:${line} — ${text}` },
						ctx,
					),
				context,
			);
			return answered({});
		},
	});
}

/** `progress`: one short line from the card's own agent. */
function progress() {
	return defineTool({
		name: "progress",
		description: `Reports one short progress line on the card your session owns (${BOARD_FROM}). Answers the updated card.`,
		parameters: obj({ ...BOARD_ARG, card: CardId, text: str({ max: 200 }) }),
		structuredOutputSchema: Card,
		execute: async ({ board, card: id, text }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const held = await getThingWith(BoardKind, board, "write", ctx);
					return await held.progress({ card: id, text }, ctx);
				}, context),
			),
	});
}

/** `block`: add dependencies from the card's own agent. */
function block() {
	return defineTool({
		name: "block",
		description: `Adds cards this card waits for (${BOARD_FROM}); only this card's own agent may call it. Answers the updated card.`,
		parameters: obj({ ...BOARD_ARG, card: CardId, blockedBy: arr(CardId, { max: 50 }) }),
		structuredOutputSchema: Card,
		execute: async ({ board, card: id, blockedBy }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const held = await getThingWith(BoardKind, board, "write", ctx);
					return await held.block({ card: id, blockedBy }, ctx);
				}, context),
			),
	});
}

/** `finish`: mark the card Done without code; refused while there are unlanded commits. */
function finish() {
	return defineTool({
		name: "finish",
		description: `Finishes your card without code (research, a question answered) with a summary of the result (${BOARD_FROM}). Refused while the branch has unlanded commits. Answers \`{}\`.`,
		parameters: obj({ ...BOARD_ARG, card: CardId, summary: str({ min: 1, max: 20_000 }) }),
		structuredOutputSchema: obj({}),
		execute: async ({ board, card, summary }, _api, context) => {
			await chord(
				async (ctx) => (await getThingWith(BoardKind, board, "write", ctx)).finish({ card, summary }, ctx),
				context,
			);
			return answered({});
		},
	});
}

/** `start`: begins a card's work: a branch, a worktree, a session of its own. */
function start() {
	return defineTool({
		name: "start",
		description: `Starts a card on the board: it gets a branch, a worktree and a session of its own that is told what to do (${BOARD_FROM}). Refused while the board is paused or at capacity; the card queues meanwhile. Answers \`{}\`.`,
		parameters: obj({ ...BOARD_ARG, card: CardId }),
		structuredOutputSchema: obj({}),
		execute: async ({ board, card }, _api, context) => {
			await chord(async (ctx) => (await getThingWith(BoardKind, board, "write", ctx)).start({ card }, ctx), context);
			return answered({});
		},
	});
}

/** `land`: land a card's committed work on the base. */
function land() {
	return defineTool({
		name: "land",
		description: `Lands a card in Review on the base, where the board's settings let agents land work, through the board's checks and landing shape (${BOARD_FROM}). Answers the card, landed or with the reason it could not be.`,
		parameters: obj({ ...BOARD_ARG, card: CardId }),
		structuredOutputSchema: obj({ landed: str() }),
		execute: async ({ board, card }, _api, context) => {
			const landed = await chord(
				async (ctx) => (await getThingWith(BoardKind, board, "write", ctx)).land({ card }, ctx),
				context,
			);
			return answered({ landed: landed.progress });
		},
	});
}

/** `ready`: offer this card's committed work for review. */
function ready() {
	return defineTool({
		name: "ready",
		description: `Offers the card your session owns for review (${BOARD_FROM}) with a summary and how it was tested. Answers \`{}\`.`,
		parameters: obj({
			...BOARD_ARG,
			card: CardId,
			summary: str({ min: 1, max: 20_000 }),
			tests: str({ max: 20_000 }),
		}),
		structuredOutputSchema: obj({}),
		execute: async ({ board, card: id, summary, tests }, _api, context) => {
			// The board is opened with write first, and the card is checked against this session before anything is
			// raised: a request raised for a card this session does not own (or one already in Review) would be
			// answered by nobody, because no review row would ever be written for it.
			const card = await chord(async (ctx) => {
				const held = await getThingWith(BoardKind, board, "write", ctx);
				const all = await until(held.cards, () => true, ctx);
				const statuses = await until(held.statuses, () => true, ctx);
				const found = all.find((each) => each.id === id);
				if (found === undefined) throw new Error(`kanban: no card ${id}`);
				if (found.archived) throw new Error(`kanban: card #${found.number} is archived`);
				if (stageOf(statuses, found.status) !== "working") {
					throw new Error(`kanban: card #${found.number} is not working; only a working card is offered`);
				}
				const mine = ctx.principal?.kind === "worker" ? ctx.principal.session : null;
				if (found.session !== mine) {
					throw new Error(`kanban: only card #${found.number}'s own agent may offer it`);
				}
				// The card came back to work and is offered anew: an older offer left in the Inbox would ask about work
				// that is gone. One that can't be taken back never holds up the new one.
				if (mine !== null) await withdrawOffers(mine, [], ctx).catch(() => undefined);
				return { number: found.number, title: found.title };
			}, context);
			const raised = await raiseAsAgents(
				Review,
				{
					input: { board, card: id, number: card.number, title: card.title, summary, tests },
					why: "The agent offers its work for review.",
				},
				context,
			);
			await chord(
				async (ctx) =>
					(await getThingWith(BoardKind, board, "write", ctx)).ready(
						{ card: id, summary, tests, request: raised.request },
						ctx,
					),
				context,
			);
			return answered({});
		},
	});
}

export default defineFacet((host, self) => {
	serveOfferKeeper(host);
	thingTools(self, BoardKind, {
		description: "Kanban boards: cards with columns, labels, dependencies and comments that people and agents share.",
		instructions:
			"Boards are project planning surfaces. Use `cards` to list, `card` to read one with its description and " +
			"comments, `files` and `file` to see the pictures and files on it, `create` to add cards, `propose` to let the person pick from cards you suggest, `edit` to refine them, `move` to change columns, and `comment` to leave " +
			"decisions. A card session reports with progress and depends on other cards with block; a blocked card cannot " +
			"move forward until every blocker reaches " +
			"Done. Prefer clear descriptions and small cards.",
		tools: ({ here }) => [
			make(here),
			cards(),
			card(),
			files(),
			file(),
			create(),
			propose(),
			edit(),
			move(),
			comment(),
			note(),
			progress(),
			block(),
			start(),
			land(),
			ready(),
			finish(),
		],
	});
});
