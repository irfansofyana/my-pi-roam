// The Kanban app in a page of a real browser on a real Pi: every board the person can reach, each row saying what needs
// them, computed from that board's own cards.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import threadsWeb from "../../threads/web.tsx";
import { CardSessionContext } from "../card-session-context.tsx";
import { type BoardId, BoardKind } from "../contract.ts";
import { KANBAN_RAIL_ROWS } from "../rail.tsx";
import { KanbanAppPage } from "../todo.tsx";
import { card, LONG_AGO } from "./card.ts";
import { putCards } from "./cards.node.ts";

type Boards = { readonly page: ComponentPage; readonly busy: BoardId; readonly calm: BoardId };

/** The owner's page over two boards: Busy board in Team, with a card for each reason to look, and Calm board at the top. */
async function boards(): Promise<Boards> {
	const page = await componentPage({ as: "owner", facets: [{ name: "threads", facet: threadsWeb }] });
	const busy = await page.make(BoardKind, { name: "Busy board" });
	const by = { kind: "person", person: page.person } as const;
	const made = { kind: BoardKind.name, name: "Calm board", workspace: page.pi, input: {}, by };
	const calm = (await page.things.make(made)) as BoardId;
	await putCards(busy, [
		card({ id: "c1", title: "Broke the build", problem: "git failed" }),
		card({ id: "c2", title: "Ready to land", status: "review", number: 2 }),
		card({
			id: "c3",
			title: "Went silent",
			status: "working",
			number: 3,
			progress: "Reading",
			session: ids.session("agent"),
			progressAt: LONG_AGO(),
		}),
	]);
	await putCards(calm, [card({ id: "c4", title: "All good" })]);
	return { page, busy, calm };
}

/** Draws one section of the app. */
function show(page: ComponentPage, kind: "todo" | "boards" | "running") {
	page.render(<KanbanAppPage focus={null} path={[]} root={page.pi} route={{ value: { kind } } as never} />);
}

/** A board's row in the rail's tree, as the coding app hands it to the row's end. */
const railRow = (workspace: ComponentPage["pi"], thing: BoardId, letIn = true) =>
	({ kind: "thing", workspace, thing, thingKind: BoardKind.name, name: "Board", from: null, letIn }) as never;

describe("the coding rail", () => {
	const End = KANBAN_RAIL_ROWS[0]!.line!;

	it("counts what needs a person at a board's row end, and why in its tooltip", async () => {
		const { page, busy } = await boards();
		page.render(<End row={railRow(page.team, busy)} />);
		await page.screen.findByText("3 need you");
		const count = document.querySelector("[data-kanban-rail-count]");
		assert.equal(count?.getAttribute("data-kanban-rail-count"), "negative", "a failure is the loudest");
		assert.match(count?.getAttribute("title") ?? "", /1 failed · 1 quiet · 1 to review/);
	});

	it("says nothing for a calm board or one the reader may not open", async () => {
		const { page, busy, calm } = await boards();
		page.render(
			<>
				<End row={railRow(page.pi, calm)} />
				<End row={railRow(page.team, busy, false)} />
				<CardSessionContext name="#3 Went silent" session={ids.session("agent")} workspace={page.team} />
			</>,
		);
		// The session's card is read from the same boards, so once it shows they have answered.
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-session-card]") !== null));
		await page.loaded();
		assert.equal(document.querySelector("[data-kanban-rail-count]"), null);
	});

	it("shows a card's state on its session's row without repeating the title", async () => {
		const { page } = await boards();
		page.render(<CardSessionContext name="#3 Went silent" session={ids.session("agent")} workspace={page.team} />);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-session-card]") !== null));
		const link = document.querySelector("[data-kanban-session-card]");
		assert.match(link?.textContent ?? "", /^Quiet/);
		assert.doesNotMatch(link?.textContent ?? "", /Went silent/);
		assert.match(link?.getAttribute("aria-label") ?? "", /#3 Went silent · Busy board: Quiet/);
	});
});

describe("the Kanban app", () => {
	it("lists every board with what needs the person, and says nothing for a calm one", async () => {
		const { page } = await boards();
		show(page, "boards");
		await page.screen.findByText("Busy board");
		await page.screen.findByText("Calm board");
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-app-counts]") !== null, "counts show"));
		const counts = document.querySelector("[data-kanban-app-counts]")?.textContent ?? "";
		assert.match(counts, /1 failed/);
		assert.match(counts, /1 quiet/);
		assert.match(counts, /1 to review/);
		assert.match(document.querySelector("[data-kanban-app-nothing]")?.textContent ?? "", /Nothing needs you/);
	});

	it("draws the three sections and puts each needing card under its board", async () => {
		const { page } = await boards();
		show(page, "todo");
		await page.screen.findByText("in Busy board");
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
	});
});
