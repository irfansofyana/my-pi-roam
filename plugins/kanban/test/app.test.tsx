// The Kanban app in a page of a real browser on a real Pi: every board the person can reach, each row saying what needs
// them, computed from that board's own cards.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import threadsWeb from "../../threads/web.tsx";
import { appRoute, KanbanAppPage } from "../app.tsx";
import { CardSessionContext } from "../card-session-context.tsx";
import { type BoardId, BoardKind } from "../contract.ts";
import { placeIn } from "../places.ts";
import { KANBAN_RAIL_ROWS } from "../rail.tsx";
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

/** Draws the app, asked for at `focus`. */
function show(page: ComponentPage, focus: ComponentPage["pi"] | null = null) {
	const at = focus === null ? null : { kind: "workspace", workspace: focus };
	page.render(<KanbanAppPage focus={at as never} path={[]} root={page.pi} route={{ value: null } as never} />);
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
	const board = (id: BoardId) => document.querySelector(`[data-kanban-app-board="${id}"]`);

	it("lists every board on one page, each with the cards that need the person", async () => {
		const { page, busy, calm } = await boards();
		show(page);
		await waitFor(() => assert.equal(board(busy)?.querySelectorAll("[data-kanban-app-card]").length, 3));
		const rows = [...board(busy)!.querySelectorAll("[data-kanban-app-card]")].map((row) => row.textContent ?? "");
		assert.match(rows.join(" | "), /#1 Broke the build.*Failed.*#3 Went silent.*Quiet.*#2 Ready to land.*Waiting/);
		assert.match(board(busy)?.textContent ?? "", /3 need you/);
		await waitFor(() => assert.match(board(calm)?.textContent ?? "", /Nothing needs you/));
		assert.doesNotMatch(document.body.textContent ?? "", /All good/, "a calm card is not in the list");
	});

	it("lists a working card its board has nothing to ask about", async () => {
		const { page, calm } = await boards();
		const session = ids.session("busy");
		await putCards(calm, [
			card({ id: "c5", title: "At it", status: "working", session, progressAt: Date.now() as never }),
		]);
		show(page);
		await waitFor(() => assert.match(board(calm)?.textContent ?? "", /1 running.*At it/));
	});

	it("opens a board's settings where it is listed", async () => {
		const { page, busy } = await boards();
		show(page);
		await waitFor(() => assert.ok(board(busy)?.querySelector("[data-kanban-app-settings]")));
		await page.user.click(board(busy)!.querySelector("[data-kanban-app-settings]")!);
		const atOnce = () => document.querySelector<HTMLInputElement>("[data-kanban-setting='at-once']");
		await waitFor(() => assert.ok(atOnce() !== null));
		await page.user.clear(atOnce()!);
		await page.user.type(atOnce()!, "5");
		await page.user.click(page.screen.getByText("Save"));
		await waitFor(() => assert.equal(atOnce(), null, "a save closes them"));
		await page.user.click(board(busy)!.querySelector("[data-kanban-app-settings]")!);
		await waitFor(() => assert.equal(atOnce()?.value, "5"));
	});

	it("offers a board to a project that has none, first when it was asked from there", async () => {
		const page = await componentPage({ as: "owner", facets: [{ name: "threads", facet: threadsWeb }] });
		show(page, page.team);
		await page.screen.findByText(/has no board yet/);
		await page.user.click(document.querySelector("[data-kanban-app-make]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-app-board]") !== null));
		assert.equal(document.querySelector("[data-kanban-app-without]"), null);
	});

	it("still opens at the addresses of its old sections", () => {
		for (const old of ["~boards", "~inbox", "~orchestrator"]) assert.deepEqual(appRoute.parse([old])?.value, null);
		assert.equal(appRoute.parse(["elsewhere"]), undefined);
	});

	it("finds the project an address is in, the innermost, never Pi itself", () => {
		const place = (workspace: string, top = false) => ({ workspace: workspace as never, name: workspace, top });
		const places = [place("pi", true), place("group"), place("shop")];
		assert.equal(placeIn("/w/pi/group/shop/session/t/thing", places)?.workspace, "shop");
		assert.equal(placeIn("/w/pi/group", places)?.workspace, "group");
		assert.equal(placeIn("/w/pi", places), undefined);
		assert.equal(placeIn("/", places), undefined);
	});
});
