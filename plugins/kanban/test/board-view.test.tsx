// The board page in a real browser on a real Pi: columns and cards render live, a blocked card says why, a card opens its
// panel with description and comments, the new-card form makes a card, and a viewer gets no controls.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ids, targetPath } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import threadsWeb from "../../threads/web.tsx";
import { type BoardId, BoardKind, BoardView, type Card, FIRST_CONFIG } from "../contract.ts";
import { card, LONG_AGO } from "./card.ts";
import { cardsOf, putCards, repository } from "./cards.node.ts";

/** The page at the address, as the frame draws it. */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** The two cards most cases start from: the second waits for the first. */
const TWO: readonly Card[] = [
	card({
		id: "c1",
		title: "First card",
		description: "Write the plan.",
		labels: ["planning"],
		comments: [
			{
				id: "m1",
				author: { kind: "person", id: ids.person("anna"), name: "Anna" },
				text: "Looks clear.",
				at: 1_800_000_000_000 as Card["createdAt"],
			},
		],
	}),
	card({ id: "c2", number: 2, title: "Blocked card", order: 2048, blockedBy: ["c1"] }),
];

/** An editor's page on the board Sprint with `cards`. */
async function sprint(
	cards: readonly Card[] = TWO,
): Promise<{ readonly page: ComponentPage; readonly board: BoardId }> {
	const page = await componentPage({ facets: [{ name: "threads", facet: threadsWeb }] });
	const board = await page.make(BoardKind, { name: "Sprint" });
	await putCards(board, cards);
	page.show(board, BoardView);
	return { page, board };
}

/** The owner's page on a project's board with one card, at work in a worktree where it changed two files. */
async function withWork(work: Partial<Card> & { readonly id: string }): Promise<ComponentPage> {
	const page = await componentPage({
		as: "owner",
		facets: [{ name: "threads", facet: threadsWeb }],
		address: async ({ pi, team, person }, things) => {
			const { folder, worktree } = await repository("card/7-with-changes");
			const by = { kind: "person", person } as const;
			const place = { kind: Project.name, name: "Shop", workspace: team, input: { folder }, by };
			const workspace = await things.makeWorkspace(place);
			const made = { kind: BoardKind.name, name: "Sprint", workspace, input: {}, by };
			const board = (await things.make(made)) as BoardId;
			await putCards(board, [card({ status: "working", branch: "card/7-with-changes", worktree, ...work })]);
			return targetPath(
				[pi, team, workspace],
				{ kind: "thing", workspace, thing: board },
				{ kind: "view", view: BoardView },
			);
		},
	});
	page.render(<Page />);
	return page;
}

/** The page's next call of `method` for a card: which card it named, once made; the server never gets it. */
function asksFor(page: ComponentPage, method: "start" | "land") {
	const held = page.calls.hold(BoardKind, method);
	return async () => {
		const { args } = await held.made;
		held.refuse(new Error("Not in this test."));
		return (args[0] as { readonly card: string }).card;
	};
}

/** `files` as a paste or a drop carries them. */
function carrying(...files: readonly File[]): DataTransfer {
	const data = new DataTransfer();
	for (const file of files) data.items.add(file);
	return data;
}

const pasted = (file: File) =>
	new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: carrying(file) });

describe("the board page", () => {
	it("shows the columns and cards, opens a blocked card with its description and comments", async () => {
		const { page } = await sprint();
		await page.screen.findByText("First card");
		await page.screen.findByText("Blocked card");
		assert.equal(document.querySelectorAll("[data-kanban-column]").length, 4);
		assert.match(document.querySelector("[data-kanban-summary]")?.textContent ?? "", /2 cards in 4 columns/);
		assert.match(document.querySelector("[data-kanban-card='c2']")?.textContent ?? "", /Blocked by #1/);
		await page.user.click(document.querySelector("[data-kanban-card='c2']")!);
		await page.screen.findByText("No description.");
		assert.match(document.querySelector("[data-kanban-card-panel='c2']")?.textContent ?? "", /Blocked by #1/);
		assert.match(document.querySelector("[data-kanban-card-panel='c2']")?.textContent ?? "", /Comments \(0\)/);
	});

	it("creates a card from the new-card form and opens it", async () => {
		const { page, board } = await sprint();
		await page.screen.findByText("First card");
		await page.user.click(page.screen.getByRole("button", { name: "New card" }));
		await page.screen.findByText("Add card");
		await page.user.type(document.querySelector("[data-kanban-new-title]")!, "Ship it");
		await page.user.type(document.querySelector("[data-kanban-new-description]")!, "Check the release");
		await page.user.click(page.screen.getByRole("button", { name: "Add card" }));
		const made = await waitFor(async () => {
			const found = (await cardsOf(board)).find((each) => !TWO.some(({ id }) => id === each.id));
			assert.ok(found !== undefined);
			return found;
		});
		assert.equal(made.title, "Ship it");
		assert.equal(made.description, "Check the release");
		await waitFor(() => assert.ok(document.querySelector(`[data-kanban-card-panel='${made.id}']`) !== null));
		assert.match(document.querySelector(`[data-kanban-card-panel='${made.id}']`)?.textContent ?? "", /Ship it/);
	});

	it("lays a card's patch side by side when asked", async () => {
		const page = await withWork({ id: "c9", number: 9, title: "Side by side" });
		await page.screen.findByText("Side by side");
		await page.user.click(document.querySelector("[data-kanban-card='c9']")!);
		await page.user.click(await page.screen.findByText("Show changes"));
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-change-file]") !== null));
		await page.user.click(document.querySelector("[data-kanban-change-file='src/app.ts']")!);
		await page.user.click(document.querySelector("[data-kanban-changes-side]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-patch-side]") !== null, "side view shows"));
		const side = document.querySelector("[data-kanban-patch-side]")?.textContent ?? "";
		assert.match(side, /-old line/);
		assert.match(side, /\+added line/);
	});

	it("sends a pasted picture and a picked file with a comment, shows them in it, and drops one on request", async () => {
		const { page, board } = await sprint([card({ id: "c8", number: 8, title: "Talk here" })]);
		await page.screen.findByText("Talk here");
		await page.user.click(document.querySelector("[data-kanban-card='c8']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-comment-input]") !== null));
		const said = async () => (await cardsOf(board))[0]!.comments;
		const waiting = () => document.querySelectorAll("[data-kanban-waiting-file]");
		const box = document.querySelector("[data-kanban-comment-input]")!;
		const shot = new File(["png"], "shot.png", { type: "image/png" });
		await page.user.click(box);
		box.dispatchEvent(pasted(shot));
		await waitFor(() => assert.equal(waiting().length, 1, "the pasted picture waits"));
		assert.deepEqual(await said(), [], "nothing is sent before Send");
		const picker = document.querySelector<HTMLInputElement>("[data-kanban-composer] input[type=file]")!;
		picker.files = carrying(new File(["log"], "run.log", { type: "text/plain" })).files;
		picker.dispatchEvent(new Event("change", { bubbles: true }));
		await waitFor(() => assert.equal(waiting().length, 2, "the picked file waits"));
		await page.user.click(page.screen.getByRole("button", { name: "Remove run.log" }));
		await waitFor(() => assert.equal(waiting().length, 1));
		await page.user.click(document.querySelector("[data-kanban-comment-submit]")!);
		const file = await waitFor(async () => {
			const [comment] = await said();
			assert.equal(comment?.text, "");
			assert.equal(comment.files?.length, 1);
			return comment.files[0]!;
		});
		await waitFor(() => assert.equal(waiting().length, 0, "the box empties"));
		document.querySelector("[data-kanban-card-panel] h3, [data-kanban-card-panel] h2")!.dispatchEvent(pasted(shot));
		await waitFor(() => assert.equal(waiting().length, 1, "a paste anywhere in the card joins the comment"));
		const shown = () => document.querySelector(`[data-kanban-comment] [data-kanban-attachment='${file}']`);
		await waitFor(() => assert.match(shown()?.textContent ?? "", /shot\.png/));
		assert.equal(document.querySelector("[data-kanban-attachments] [data-kanban-attachment]"), null, "shown once");
		// The picture comes after its name, and moves what is below it.
		await waitFor(() => assert.ok(shown()!.querySelector("img")?.complete));
		await page.loaded();
		await page.user.click(document.querySelector(`[data-kanban-attachment-drop='${file}']`)!);
		await waitFor(() => assert.equal(shown(), null, "dropped"));
	});

	it("shows a card's changes on request, a file's patch when picked", async () => {
		const page = await withWork({ id: "c7", number: 7, title: "With changes" });
		await page.screen.findByText("With changes");
		await page.user.click(document.querySelector("[data-kanban-card='c7']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-changes-load]") !== null));
		await page.user.click(document.querySelector("[data-kanban-changes-load]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-change-file='src/app.ts']") !== null));
		assert.match(document.querySelector("[data-kanban-patch]")?.textContent ?? "", /\+hello/);
		await page.user.click(document.querySelector("[data-kanban-change-file='src/app.ts']")!);
		await waitFor(() =>
			assert.match(document.querySelector("[data-kanban-patch]")?.textContent ?? "", /\+added line/),
		);
		// A note on a line travels into the comment a person writes, naming the line in the file.
		await page.user.click(document.querySelector("[data-kanban-note-index='6']")!);
		await page.user.type(page.screen.getByLabelText("Your note"), "this should not be here");
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-notes]") !== null, "the note is listed"));
		await page.user.click(document.querySelector("[data-kanban-notes-to-comment]")!);
		const comment = document.querySelector("[data-kanban-comment-input]");
		assert.match(comment?.textContent ?? "", /src\/app\.ts:1 — this should not be here/);
	});

	it("captures a thought in one field, first line as the title", async () => {
		const { page, board } = await sprint([]);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-kanban-capture]") !== null, "the capture field shows"),
		);
		const field = document.querySelector("[data-kanban-capture]")!;
		await page.user.type(field, "Fix the header");
		await page.user.keyboard("{Shift>}{Enter}{/Shift}Details for the doer.{Enter}");
		const made = await waitFor(async () => {
			const found = (await cardsOf(board)).find((each) => !TWO.some(({ id }) => id === each.id));
			assert.ok(found !== undefined);
			return found;
		});
		assert.equal(made.title, "Fix the header");
		assert.equal(made.description, "Details for the doer.");
		await waitFor(() => assert.ok(document.querySelector(`[data-kanban-card-panel='${made.id}']`) !== null));
	});

	it("lists what needs a person above the columns and opens a card from it", async () => {
		const { page } = await sprint([
			card({ id: "c1", number: 1, title: "Broke the build", problem: "git worktree add failed", status: "backlog" }),
			card({
				id: "c2",
				number: 2,
				title: "Went silent",
				status: "working",
				progress: "Reading files",
				session: ids.session("agent"),
				progressAt: LONG_AGO(),
			}),
			card({ id: "c3", number: 3, title: "Ready to land", status: "review" }),
			card({ id: "c4", number: 4, title: "Nothing to do", status: "backlog", comments: [] }),
		]);
		await page.screen.findByText("Nothing to do");
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-todo]") !== null, "the strip shows"));
		assert.ok(document.querySelector("[data-kanban-todo-card='c1']") !== null, "the failure is listed");
		assert.ok(document.querySelector("[data-kanban-todo-card='c2']") !== null, "the quiet card is listed");
		assert.ok(document.querySelector("[data-kanban-todo-card='c3']") !== null, "the review is listed");
		assert.equal(document.querySelector("[data-kanban-todo-card='c4']"), null, "a quiet backlog card is not");
		assert.match(document.querySelector("[data-kanban-todo-group='failed']")?.textContent ?? "", /Failed \(1\)/);
		await page.user.click(document.querySelector("[data-kanban-todo-card='c1']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-card-panel='c1']") !== null));
		assert.match(
			document.querySelector("[data-kanban-card-panel='c1']")?.textContent ?? "",
			/git worktree add failed/,
		);
	});

	it("marks a working card quiet when its progress line is old", async () => {
		const { page } = await sprint([
			card({
				id: "c9",
				number: 9,
				title: "Slow one",
				status: "working",
				progress: "Reading files",
				session: ids.session("agent"),
				progressAt: LONG_AGO(),
			}),
		]);
		await page.screen.findByText("Slow one");
		await page.user.click(document.querySelector("[data-kanban-card='c9']")!);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-kanban-card-quiet]") !== null, "the quiet line shows"),
		);
		assert.match(document.querySelector("[data-kanban-card-quiet]")?.textContent ?? "", /Quiet since/);
	});

	it("removes write controls when the board is read only", async () => {
		const { page } = await sprint();
		await page.screen.findByText("First card");
		await page.setRole("viewer");
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-new]") === null, "New card is gone"));
		await page.user.click(document.querySelector("[data-kanban-card='c1']")!);
		await page.screen.findByText("Write the plan.");
		assert.ok(document.querySelector("[data-kanban-edit]") === null, "no Edit button");
		assert.ok(document.querySelector("[data-kanban-archive]") === null, "no Archive button");
		assert.ok(document.querySelector("[data-kanban-comment-input]") === null, "no comment form");
	});

	it("starts a card from its tile, and offers Start again on a stopped one", async () => {
		const { page } = await sprint([
			TWO[0]!,
			card({ id: "c2", number: 2, title: "Stopped", status: "working", progress: "Stopped" }),
		]);
		await page.screen.findByText("Stopped");
		await page.loaded();
		const started = asksFor(page, "start");
		await page.user.click(document.querySelector("[data-kanban-tile-start='c1']")!);
		assert.equal(await started(), "c1");
		await page.loaded();
		assert.match(document.querySelector("[data-kanban-card='c2']")?.textContent ?? "", /No agent working/);
		await page.user.click(document.querySelector("[data-kanban-card='c2']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-start]") !== null, "Start is back"));
		assert.equal(document.querySelector("[data-kanban-stop]"), null, "nothing to stop");
	});

	it("takes a queued card out of the queue, and does not offer to start it twice", async () => {
		const { page } = await sprint([
			card({ id: "c1", autoStart: true, progress: "Queued" }),
			// As many agents at work as the board takes, so the queue waits.
			...Array.from({ length: FIRST_CONFIG.atOnce }, (_, index) =>
				card({ id: `w${index}`, number: index + 2, status: "working", session: ids.session(`agent${index}`) }),
			),
		]);
		await waitFor(() => assert.match(document.body.textContent ?? "", /Queued: starts when an agent is free/));
		assert.equal(document.querySelector("[data-kanban-tile-start]"), null);
		await page.user.click(document.querySelector("[data-kanban-card='c1']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-unqueue]") !== null));
		assert.equal(document.querySelector("[data-kanban-start]"), null);
	});

	it("lands a card again after a failed landing, never restarts it", async () => {
		const { page } = await sprint([
			card({
				id: "c1",
				status: "review",
				worktree: "/tmp/w",
				branch: "card/1",
				problem: "The checks failed\nline two",
			}),
		]);
		await waitFor(() => assert.match(document.body.textContent ?? "", /The checks failed/));
		await page.user.click(document.querySelector("[data-kanban-card='c1']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-land]") !== null, "landing is offered"));
		assert.equal(document.querySelector("[data-kanban-start]"), null, "starting is not");
		const landed = asksFor(page, "land");
		await page.user.click(document.querySelector("[data-kanban-land]")!);
		assert.equal(await landed(), "c1");
	});

	it("moves a dragged card, and refuses dropping unlanded work on Done", async () => {
		const { page, board } = await sprint([
			TWO[0]!,
			card({ id: "c2", number: 2, title: "Unlanded", status: "review", worktree: "/tmp/w" }),
		]);
		await page.screen.findByText("Unlanded");
		const drag = async (id: string, column: string) => {
			const tile = document.querySelector(`[data-kanban-card='${id}']`)!.parentElement!;
			const dataTransfer = new DataTransfer();
			const sends = (on: Element, type: string) =>
				on.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
			sends(tile, "dragstart");
			await waitFor(() => assert.ok(tile.hasAttribute("data-dragging")));
			const target = document.querySelector(`[data-kanban-column='${column}']`)!;
			sends(target, "dragover");
			sends(target, "drop");
		};
		await drag("c1", "working");
		const statusOf = async (id: string) => (await cardsOf(board)).find((each) => each.id === id)?.status;
		await waitFor(async () => assert.equal(await statusOf("c1"), "working"));
		await drag("c2", "done");
		await waitFor(() => assert.match(document.body.textContent ?? "", /#2 has work that is not landed yet/));
		assert.equal(await statusOf("c2"), "review");
	});

	it("filters the columns, and closes the open card with Escape", async () => {
		const { page } = await sprint();
		await page.screen.findByText("First card");
		await page.user.type(document.querySelector("[data-kanban-filter]")!, "blocked");
		await waitFor(() => assert.equal(document.querySelector("[data-kanban-card='c1']"), null));
		await page.user.click(document.querySelector("[data-kanban-card='c2']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-card-panel='c2']") !== null));
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(document.querySelector("[data-kanban-card-panel]"), null));
	});
});
