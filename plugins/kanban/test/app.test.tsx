// The Kanban app on page stand-ins: every board the person can reach, each row saying what needs them, computed from
// that board's own cards.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import threadsWeb from "../../threads/web.tsx";
import { BoardKind, type Card, FIRST_CONFIG, FIRST_STATUSES, type Status } from "../contract.ts";
import { CardSessionContext } from "../card-session-context.tsx";
import { KANBAN_RAIL_ROWS } from "../rail.tsx";
import { KanbanAppPage } from "../todo.tsx";
import kanbanWeb from "../web.tsx";

const pi = ids.workspace("pi");
const busy = ids.thing("b1", BoardKind);
const calm = ids.thing("b2", BoardKind);
const NOW = 1_800_000_000_000 as EpochMs;

function card(overrides: Partial<Card> & { id: string }): Card {
	return {
		number: 1,
		title: overrides.id,
		description: "",
		status: "backlog",
		order: 1024,
		labels: [],
		blockedBy: [],
		archived: false,
		author: { kind: "person", id: ids.person("anna"), name: "Anna" },
		createdAt: NOW,
		updatedAt: NOW,
		worker: "agent",
		responsible: null,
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
		...overrides,
	} as Card;
}

let standIns: PageStandIns;

beforeEach(async () => {
	const config = standInValue(FIRST_CONFIG);
	const statuses = standInValue<Status[]>([...FIRST_STATUSES]);
	const empty = standInValue<Card[]>([]);
	const cardsByBoard = new Map<string, ReturnType<typeof standInValue<Card[]>>>([
		[
			busy as unknown as string,
			standInValue<Card[]>([
				card({ id: "c1", title: "Broke the build", problem: "git failed" }),
				card({ id: "c2", title: "Ready to land", status: "review", number: 2 }),
				card({
					id: "c3",
					title: "Went silent",
					status: "working",
					number: 3,
					progress: "Reading",
					session: ids.session("agent"),
					progressAt: (Date.now() - 20 * 60_000) as EpochMs,
				}),
			]),
		],
		[calm as unknown as string, standInValue<Card[]>([card({ id: "c4", title: "All good" })])],
	]);
	standIns = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [
					{ thing: busy, kind: BoardKind.name, name: "Busy board", ticks: ["read", "write"] },
					{ thing: calm, kind: BoardKind.name, name: "Calm board", ticks: ["read", "write"] },
				],
			},
			serve: [
				standIn(BoardKind, ({ self, thing }) => {
					const cards = cardsByBoard.get(thing as unknown as string) ?? empty;
					const one = (): Card => cards.value[0]!;
					return {
						config: () => config.watch(self),
						statuses: () => statuses.watch(self),
						cards: () => cards.watch(self),
						configure: async () => FIRST_CONFIG,
						create: async () => one(),
						edit: async () => one(),
						move: async () => one(),
						comment: async () => one(),
						archive: async () => one(),
						start: async () => one(),
						stop: async () => one(),
						progress: async () => one(),
						block: async () => one(),
						ready: async () => one(),
						changes: async () => ({ branch: "", base: "", files: [], patch: "", truncated: false }),
						beginAttachment: async () => ({ attachment: "a1", parts: 1 }),
						putAttachmentPart: async () => null,
						dropAttachment: async () => null,
						attachments: async () => [],
						attachmentPart: async () => "",
						reviews: async () => [],
						land: async () => one(),
						finish: async () => one(),
					};
				}),
			],
			builtIns: ["things", "coding", "transcript", "preferences", "home"],
			facets: [
				{ name: "kanban", facet: kanbanWeb },
				{ name: "threads", facet: threadsWeb },
			],
			address: `/w/${pi}`,
		},
		context,
	);
});

afterEach(() => standIns.close(context));

/** Draws one section of the app. */
function show(kind: "todo" | "boards" | "running") {
	standIns.render(<KanbanAppPage root={pi} path={[]} focus={null} route={{ value: { kind } } as never} />);
}

/** A board's row in the rail's tree, as the coding app hands it to the row's end. */
const railRow = (thing: typeof busy, letIn = true) =>
	({ kind: "thing", workspace: pi, thing, thingKind: BoardKind.name, name: "Board", from: null, letIn }) as never;

describe("the coding rail", () => {
	const End = KANBAN_RAIL_ROWS[0]!.line!;

	it("counts what needs a person at a board's row end, and why in its tooltip", async () => {
		standIns.render(<End row={railRow(busy)} />);
		await standIns.screen.findByText("3 need you");
		const count = document.querySelector("[data-kanban-rail-count]");
		assert.equal(count?.getAttribute("data-kanban-rail-count"), "negative", "a failure is the loudest");
		assert.match(count?.getAttribute("title") ?? "", /1 failed · 1 quiet · 1 to review/);
	});

	it("says nothing for a calm board or one the reader may not open", async () => {
		standIns.render(
			<>
				<End row={railRow(calm)} />
				<End row={railRow(busy, false)} />
				<CardSessionContext name="#3 Went silent" session={ids.session("agent")} workspace={pi} />
			</>,
		);
		// The session's card is read from the same boards, so once it shows they have answered.
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-session-card]") !== null));
		assert.equal(document.querySelector("[data-kanban-rail-count]"), null);
	});

	it("shows a card's state on its session's row without repeating the title", async () => {
		standIns.render(<CardSessionContext name="#3 Went silent" session={ids.session("agent")} workspace={pi} />);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-session-card]") !== null));
		const link = document.querySelector("[data-kanban-session-card]");
		assert.match(link?.textContent ?? "", /^Quiet/);
		assert.doesNotMatch(link?.textContent ?? "", /Went silent/);
		assert.match(link?.getAttribute("aria-label") ?? "", /#3 Went silent · Busy board: Quiet/);
	});
});

describe("the Kanban app", () => {
	it("lists every board with what needs the person, and says nothing for a calm one", async () => {
		show("boards");
		await standIns.screen.findByText("Busy board");
		await standIns.screen.findByText("Calm board");
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-app-counts]") !== null, "counts show"));
		const counts = document.querySelector("[data-kanban-app-counts]")?.textContent ?? "";
		assert.match(counts, /1 failed/);
		assert.match(counts, /1 quiet/);
		assert.match(counts, /1 to review/);
		assert.match(document.querySelector("[data-kanban-app-nothing]")?.textContent ?? "", /Nothing needs you/);
		assert.equal(standIns.errors.length, 0);
	});

	it("draws the three sections and puts each needing card under its board", async () => {
		show("todo");
		await standIns.screen.findByText("in Busy board");
		const rows = [...document.querySelectorAll("[data-kanban-app-card]")].map((row) => row.textContent ?? "");
		assert.equal(rows.length, 3, "one failed, one quiet, one to review");
		assert.match(rows.join(" | "), /#1 Broke the build.*Failed/);
		assert.match(rows.join(" | "), /#2 Ready to land.*Waiting for your review/);
		assert.match(rows.join(" | "), /#3 Went silent.*Quiet/);
		assert.doesNotMatch(document.body.textContent ?? "", /All good/, "a calm card is not in the list");
		assert.deepEqual(
			[...document.querySelectorAll("[data-kanban-section]")].map((row) => row.textContent),
			["To do", "Boards", "Running", "Inbox", "Sessions", "Orchestrator"],
		);
		assert.equal(standIns.errors.length, 0);
	});
});
