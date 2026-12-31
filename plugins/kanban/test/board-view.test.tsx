// The board page in a real browser on a real Pi: columns and cards render live, a blocked card says why, a card opens its
// panel with description and comments, the new-card form makes a card, and a viewer gets no controls.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ids, targetPath } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import threadsWeb from "../../threads/web.tsx";
import { type BoardId, BoardKind, BoardView, type Card, FIRST_CONFIG } from "../contract.ts";
import { card, LONG_AGO } from "./card.ts";
import { branchWith, cardsOf, changeTo, inReview, putCards, repository, writeWork } from "./cards.node.ts";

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
	return (await workOn(work)).page;
}

/** The same, with the board and the card as they were made. */
async function workOn(work: Partial<Card> & { readonly id: string }) {
	let board!: BoardId;
	let body!: Card;
	const page = await componentPage({
		as: "owner",
		facets: [{ name: "threads", facet: threadsWeb }],
		address: async ({ pi, team, person }, things) => {
			const { folder, worktree } = await repository("card/7-with-changes");
			const by = { kind: "person", person } as const;
			const place = { kind: Project.name, name: "Shop", workspace: team, input: { folder }, by };
			const workspace = await things.makeWorkspace(place);
			const made = { kind: BoardKind.name, name: "Sprint", workspace, input: {}, by };
			board = (await things.make(made)) as BoardId;
			body = card({ status: "working", branch: "card/7-with-changes", worktree, ...work });
			await putCards(board, [body]);
			return targetPath(
				[pi, team, workspace],
				{ kind: "thing", workspace, thing: board },
				{ kind: "view", view: BoardView },
			);
		},
	});
	page.render(<Page />);
	return { page, board, body };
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

/** The notes listed in the comment box, in one text. */
const boxNotes = () =>
	[...document.querySelectorAll("[data-kanban-box-note]")].map((each) => each.textContent).join("\n");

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

	it("makes a card that starts from another branch, shows it, and changes it", async () => {
		const { page, board, body } = await workOn({ id: "c7", number: 7, title: "With changes" });
		await page.screen.findByText("With changes");
		await page.user.click(page.screen.getByRole("button", { name: "New card" }));
		await page.screen.findByText("Add card");
		// The repository's own branches are offered, and any name can be typed.
		await waitFor(() => {
			const offered = [...document.querySelectorAll("datalist option")].map((each) => each.getAttribute("value"));
			assert.deepEqual(offered.sort(), ["card/7-with-changes", "main"]);
		});
		await page.user.type(document.querySelector("[data-kanban-new-title]")!, "On top");
		await page.user.type(document.querySelector("[data-kanban-base]")!, "feat/api");
		await page.user.click(page.screen.getByRole("button", { name: "Add card" }));
		await page.screen.findByText("Based on feat/api");
		const made = async () => (await cardsOf(board)).find((each) => each.id !== body.id)!;
		assert.equal((await made()).base, "feat/api");
		await page.user.click(page.screen.getByRole("button", { name: "Edit" }));
		await page.user.clear(document.querySelector("[data-kanban-base]")!);
		await page.user.click(document.querySelector("[data-kanban-edit-save]")!);
		await waitFor(async () => assert.equal((await made()).base, undefined));
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-card-base]") === null));
	});

	it("keeps a new card half written when its sheet closes, until it is made or cancelled", async () => {
		const { page } = await sprint();
		const title = () => document.querySelector<HTMLInputElement>("[data-kanban-new-title]");
		const open = async () => {
			await page.user.click(await page.screen.findByRole("button", { name: "New card" }));
			await waitFor(() => assert.ok(title() !== null));
		};
		await open();
		await page.user.type(title()!, "Half a thought");
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(title() === null));
		await open();
		assert.equal(title()!.value, "Half a thought");
		await page.user.click(document.querySelector("[data-kanban-new-cancel]")!);
		await waitFor(() => assert.ok(title() === null));
		await open();
		assert.equal(title()!.value, "");
	});

	it("keeps a comment and the notes on a card's lines after leaving the board, and no slip of Escape drops a note", async () => {
		const page = await withWork({ id: "c9", number: 9, title: "Come back later" });
		await page.screen.findByText("Come back later");
		await page.user.click(document.querySelector("[data-kanban-card='c9']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-changes-open]") !== null));
		await page.user.type(document.querySelector("[data-kanban-comment-input]")!, "Not done yet");
		await page.user.click(document.querySelector("[data-kanban-changes-open]")!);
		const line = () => document.querySelector("[data-kanban-file='src/app.ts'] [data-kanban-note-line='new:1']");
		await waitFor(() => assert.ok(line() !== null));
		const form = () => document.querySelector("[data-kanban-note-form]");
		// Nothing written: Escape leaves.
		await page.user.click(line()!);
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(form() === null));
		await page.user.click(line()!);
		const field = () => page.screen.getByLabelText<HTMLTextAreaElement>("Your note");
		await page.user.type(field(), "why this?");
		// An input method's own Escape is not the page's.
		fireEvent.keyDown(field(), { key: "Escape", isComposing: true });
		assert.ok(document.querySelector("[data-kanban-note-stayed]") === null);
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-note-stayed]") !== null));
		assert.equal(field().value, "why this?");
		await page.user.click(document.querySelector("[data-kanban-note-save]")!);
		await waitFor(() => assert.ok(form() === null));

		// Elsewhere and back: a page drawn anew.
		page.render(<p>Elsewhere</p>);
		await page.screen.findByText("Elsewhere");
		page.render(<Page />);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-file='src/app.ts'] [data-kanban-note]")));
		await page.user.click(document.querySelector("[data-kanban-changes-back]")!);
		await waitFor(() => assert.match(document.querySelector("[data-kanban-composer]")!.textContent!, /Not done yet/));
		assert.match(boxNotes(), /why this\?/);
		assert.ok(
			Object.keys(localStorage).some((key) => key.includes("card-words")),
			"kept for a page loaded again too",
		);
	});

	it("lays a card's changes side by side when asked, and goes back to the card", async () => {
		const page = await withWork({ id: "c9", number: 9, title: "Side by side" });
		await page.screen.findByText("Side by side");
		await page.user.click(document.querySelector("[data-kanban-card='c9']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-changes-open]") !== null));
		await page.user.click(document.querySelector("[data-kanban-changes-open]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-file='src/app.ts'] [data-kanban-patch]")));
		await page.user.click(document.querySelector("[data-kanban-changes-side]")!);
		const side = () => document.querySelector("[data-kanban-file='src/app.ts'] [data-kanban-patch-side]");
		await waitFor(() => assert.ok(side() !== null, "side view shows"));
		assert.match(side()!.textContent ?? "", /1-old line.*1\+added line/);
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(document.querySelector("[data-kanban-changes-page]"), null));
		assert.ok(document.querySelector("[data-kanban-card-panel='c9']") !== null, "its card is open as before");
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

	it("lists a card's changed files by itself, and sends the notes written on their lines to its agent", async () => {
		const page = await withWork({ id: "c7", number: 7, title: "With changes" });
		await page.screen.findByText("With changes");
		await page.user.click(document.querySelector("[data-kanban-card='c7']")!);
		const listed = () => document.querySelector("[data-kanban-changes]")?.textContent ?? "";
		await waitFor(() => assert.match(listed(), /2 files.*README\.md\+1.*src\/app\.ts\+1−1/));
		// A comment half written waits behind the changes.
		await page.user.click(document.querySelector("[data-kanban-comment-input]")!);
		await page.user.keyboard("Half a thought");
		await page.user.click(document.querySelector("[data-kanban-change-file='src/app.ts']")!);
		const diff = (path: string) => document.querySelector(`[data-kanban-file='${path}'] [data-kanban-patch]`);
		await waitFor(() => assert.match(diff("src/app.ts")?.textContent ?? "", /\+added line/));
		assert.match(diff("README.md")?.textContent ?? "", /\+hello/, "every file is on the page");
		const note = async (path: string, line: string, text: string) => {
			await page.user.click(
				document.querySelector(`[data-kanban-file='${path}'] [data-kanban-note-line='${line}']`)!,
			);
			await page.user.type(page.screen.getByLabelText("Your note"), text);
			await page.user.keyboard("{Enter}");
			await waitFor(() => assert.ok(document.querySelector(`[data-kanban-file='${path}'] [data-kanban-note]`)));
		};
		await note("src/app.ts", "new:1", "this should not be here");
		await note("src/app.ts", "old:1", "why did it go?");
		// The notes are of the card, not of the page: they wait while the person looks elsewhere.
		await page.user.click(document.querySelector("[data-kanban-changes-back]")!);
		await waitFor(() => assert.match(listed(), /2 notes not sent yet/));
		assert.match(document.querySelector("[data-kanban-comment-input]")?.textContent ?? "", /Half a thought/);
		await page.user.click(document.querySelector("[data-kanban-changes-open]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-notes-send]") !== null));
		await page.user.click(document.querySelector("[data-kanban-notes-send]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-notes-sent]") !== null));
		await page.user.click(document.querySelector("[data-kanban-changes-back]")!);
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-kanban-comment]")?.textContent ?? "",
				/src\/app\.ts:1 — this should not be here\nsrc\/app\.ts:1 \(removed line\) — why did it go\?/,
			),
		);
	});

	it("hides a card's changes and shows them again", async () => {
		const page = await withWork({ id: "c7", number: 7, title: "With changes" });
		await page.screen.findByText("With changes");
		await page.user.click(document.querySelector("[data-kanban-card='c7']")!);
		const files = () => document.querySelectorAll("[data-kanban-change-file]").length;
		await waitFor(() => assert.equal(files(), 2));
		await page.user.click(document.querySelector("[data-kanban-changes-hide]")!);
		await waitFor(() => assert.equal(files(), 0));
		await page.user.click(page.screen.getByText("Show changes"));
		await waitFor(() => assert.equal(files(), 2));
	});

	it("sizes the open card by its border, and keeps the size", async () => {
		const { page } = await sprint([card({ id: "c1", title: "Fix login" })]);
		await page.user.click(await page.screen.findByText("Fix login"));
		const border = () => document.querySelector<HTMLElement>("[data-kanban-splitter]")!;
		const width = () => border().parentElement!.getBoundingClientRect().width;
		await waitFor(() => assert.ok(border() !== null));
		const first = width();
		border().focus();
		await page.user.keyboard("{ArrowLeft}{ArrowLeft}");
		await waitFor(() => assert.equal(width(), first + 48));
		await page.user.click(document.querySelector("[data-kanban-card-close]")!);
		await waitFor(() => assert.equal(border(), null));
		await page.user.click(document.querySelector("[data-kanban-card]")!);
		await waitFor(() => assert.equal(width(), first + 48, "as it was left"));
		await page.user.dblClick(border());
		await waitFor(() => assert.equal(width(), first, "a double press goes back"));
	});

	it("says an agent stopped, offers to go on, and has nothing to stop", async () => {
		const { page } = await sprint([
			card({
				id: "c1",
				title: "Gave up",
				status: "working",
				progress: "Running",
				session: ids.session("agent"),
				turnEnded: { at: LONG_AGO() },
			}),
		]);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-todo-group='stopped']") !== null));
		await page.user.click(document.querySelector("[data-kanban-card='c1']")!);
		await waitFor(() => assert.equal(document.querySelector("[data-kanban-start]")?.textContent, "Continue"));
		assert.equal(document.querySelector("[data-kanban-stop]"), null);
		const started = asksFor(page, "start");
		await page.user.click(document.querySelector("[data-kanban-start]")!);
		assert.equal(await started(), "c1");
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

	it("lands a card from its panel as a pull request when that is picked", async () => {
		const { page } = await sprint([
			card({ id: "c1", status: "review", worktree: "/tmp/w", branch: "card/1", problem: "The checks failed" }),
		]);
		await waitFor(() => assert.match(document.body.textContent ?? "", /The checks failed/));
		await page.user.click(document.querySelector("[data-kanban-card='c1']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-land-how]") !== null, "the choice shows"));
		fireEvent.change(document.querySelector("[data-kanban-land-how]")!, { target: { value: "pr" } });
		const held = page.calls.hold(BoardKind, "land");
		await page.user.click(document.querySelector("[data-kanban-land]")!);
		const { args } = await held.made;
		held.refuse(new Error("Not in this test."));
		assert.deepEqual(args[0], { card: "c1", publish: "pr" });
	});

	it("asks for changes in the comment box beside Land it, once the card is in Review", async () => {
		const page = await componentPage({ as: "owner", facets: [{ name: "threads", facet: threadsWeb }] });
		const board = (await page.make(BoardKind, { name: "Sprint" })) as BoardId;
		const work = card({ id: "c1", title: "Fix login", status: "review", session: "s1" as never });
		await putCards(board, [work]);
		await inReview(page.team, page.person, board, work);
		page.show(board, BoardView);
		await page.screen.findByText("Fix login");
		await page.user.click(document.querySelector("[data-kanban-card='c1']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-review-land]") !== null));
		const beside = () => document.querySelector("[data-kanban-card-review] [data-kanban-composer]");
		assert.ok(beside() !== null, "the box is beside Land it");
		assert.equal(document.querySelectorAll("[data-kanban-composer]").length, 1, "and nowhere else");
		assert.equal(page.screen.getAllByRole("button", { name: "Request changes" }).length, 1, "one way to ask");
		assert.match(document.querySelector("[data-kanban-comment-hint]")?.textContent ?? "", /back in In progress/);
		await page.user.click(document.querySelector("[data-kanban-comment-input]")!);
		await page.user.keyboard("Keep the old name");
		const held = page.calls.hold(BoardKind, "comment");
		await page.user.click(page.screen.getByRole("button", { name: "Request changes" }));
		const { args } = await held.made;
		held.refuse(new Error("Not in this test."));
		assert.deepEqual(args[0], { card: "c1", text: "Keep the old name" });
		// Back in work while something is written: the box stays where it is, its words too.
		await waitFor(() => assert.match(beside()?.textContent ?? "", /Not in this test/));
		await changeTo(board, { ...work, status: "working" });
		await waitFor(() => assert.equal(document.querySelector("[data-kanban-review-land]"), null));
		assert.match(beside()?.textContent ?? "", /Keep the old name/);
		await page.user.click(document.querySelector("[data-kanban-comment-input]")!);
		await page.user.keyboard("{Backspace>17/}");
		await waitFor(() =>
			assert.ok(document.querySelector("[data-kanban-comments] [data-kanban-composer]") !== null, "then goes back"),
		);
	});

	it("sends the notes on a card in Review from the one box beside Land it", async () => {
		const { page, board, body } = await workOn({
			id: "c7",
			number: 7,
			title: "With changes",
			status: "review",
			session: "s1" as never,
		});
		await page.screen.findByText("With changes");
		await inReview(page.team, page.person, board, body);
		await changeTo(board, { ...body, updatedAt: (body.updatedAt + 1) as Card["updatedAt"] });
		await page.user.click(document.querySelector("[data-kanban-card='c7']")!);
		// Above the files, and read on its own: coming later it would push them from under the press.
		await waitFor(() =>
			assert.ok(document.querySelector("[data-kanban-card-review] [data-kanban-land-how]") !== null),
		);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-change-file='src/app.ts']") !== null));
		await page.user.click(document.querySelector("[data-kanban-change-file='src/app.ts']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-changes-review] [data-kanban-composer]")));
		await page.user.click(document.querySelector("[data-kanban-file='src/app.ts'] [data-kanban-note-line='new:1']")!);
		await page.user.type(page.screen.getByLabelText("Your note"), "not here");
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.match(boxNotes(), /app\.ts:1.*not here/));
		assert.equal(document.querySelector("[data-kanban-notes-send]"), null, "the bar sends nothing itself");
		const held = page.calls.hold(BoardKind, "comment");
		await page.user.click(page.screen.getByRole("button", { name: "Request changes" }));
		const { args } = await held.made;
		held.refuse(new Error("Not in this test."));
		assert.deepEqual(args[0], { card: "c7", text: "src/app.ts:1 — not here" });
	});

	it("reads a card's changes against the branch it goes to now, also once its agent has stopped", async () => {
		// Its agent's turn is over, so nothing else asks for another read.
		const turnEnded = { at: LONG_AGO() };
		const { page, board, body } = await workOn({ id: "c7", number: 7, title: "With changes", turnEnded });
		await branchWith(body, "README.md", "feat/docs");
		await page.screen.findByText("With changes");
		await page.user.click(document.querySelector("[data-kanban-card='c7']")!);
		const files = () =>
			[...document.querySelectorAll("[data-kanban-change-file]")]
				.map((file) => file.getAttribute("data-kanban-change-file"))
				.join(" ");
		await waitFor(() => assert.equal(files(), "README.md src/app.ts"));
		await changeTo(board, { ...body, base: "feat/docs" });
		await waitFor(() => assert.equal(files(), "src/app.ts"));
		// Sent to a branch that is nowhere, it shows no changes against another one.
		await changeTo(board, { ...body, base: "feat/nowhere" });
		await waitFor(() => assert.equal(files(), ""));
		await waitFor(() => assert.match(document.body.textContent ?? "", /no branch "feat\/nowhere"/));
	});

	it("notes the lines a person selects, and lets them change it", async () => {
		const { page, board, body } = await workOn({ id: "c7", number: 7, title: "With changes" });
		await writeWork(body, "src/app.ts", "one\ntwo\nthree\nfour\n");
		await changeTo(board, { ...body, status: "review", session: "s1" as never });
		await inReview(page.team, page.person, board, body);
		await changeTo(board, {
			...body,
			status: "review",
			session: "s1" as never,
			updatedAt: (body.updatedAt + 1) as never,
		});
		await page.screen.findByText("With changes");
		await page.user.click(document.querySelector("[data-kanban-card='c7']")!);
		// Above the files, and read on its own: coming later it would push them from under the press.
		await waitFor(() =>
			assert.ok(document.querySelector("[data-kanban-card-review] [data-kanban-land-how]") !== null),
		);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-change-file='src/app.ts']") !== null));
		await page.user.click(document.querySelector("[data-kanban-change-file='src/app.ts']")!);
		const file = "[data-kanban-file='src/app.ts']";
		const number = (line: number) => document.querySelector(`${file} [data-kanban-note-line='new:${line}']`)!;
		await waitFor(() => assert.ok(number(4) !== null));
		const words = (line: number) => number(line).parentElement!.querySelector("[data-at]")!.firstChild!;

		// Selected from the middle of one line to the start of the fourth, which so has none of it.
		document.getSelection()!.setBaseAndExtent(words(2), 0, words(4), 0);
		const offer = await waitFor(() => {
			const button = document.querySelector("[data-kanban-note-selected]");
			assert.ok(button !== null);
			return button;
		});
		assert.equal(offer.textContent, "Add note on lines 2–3");
		await page.user.click(offer);
		await page.user.type(page.screen.getByLabelText("Your note"), "Merge these");
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.match(boxNotes(), /app\.ts:2–3.*Merge these/));

		// One line, by its number. (Dragging over several is in browser.test.ts: this page has no pointer events.)
		await page.user.click(number(4));
		await page.user.type(await page.screen.findByLabelText("Your note"), "Too long");
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.match(boxNotes(), /app\.ts:4.*Too long/));

		await page.user.click(document.querySelector("[data-kanban-note='src/app.ts:2–3'] [data-kanban-note-edit]")!);
		await page.user.type(page.screen.getByLabelText("Your note"), ", please");
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.match(boxNotes(), /Merge these, please/));
		await page.user.click(page.screen.getByRole("button", { name: "Remove the note on 4" }));
		await waitFor(() => assert.doesNotMatch(boxNotes(), /Too long/));

		const held = page.calls.hold(BoardKind, "comment");
		await page.user.click(page.screen.getByRole("button", { name: "Request changes" }));
		const { args } = await held.made;
		held.refuse(new Error("Not in this test."));
		assert.deepEqual(args[0], { card: "c7", text: "src/app.ts:2-3 — Merge these, please" });
	});

	it("sends the notes on lines with the comment that is written", async () => {
		const page = await withWork({ id: "c7", number: 7, title: "With changes" });
		await page.screen.findByText("With changes");
		await page.user.click(document.querySelector("[data-kanban-card='c7']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-change-file='src/app.ts']") !== null));
		await page.user.click(document.querySelector("[data-kanban-change-file='src/app.ts']")!);
		const line = "[data-kanban-file='src/app.ts'] [data-kanban-note-line='new:1']";
		await waitFor(() => assert.ok(document.querySelector(line) !== null));
		await page.user.click(document.querySelector(line)!);
		await page.user.type(page.screen.getByLabelText("Your note"), "not here");
		await page.user.keyboard("{Enter}");
		await page.user.click(document.querySelector("[data-kanban-changes-back]")!);
		await waitFor(() => assert.match(boxNotes(), /app\.ts:1.*not here/));
		await page.user.click(document.querySelector("[data-kanban-comment-input]")!);
		await page.user.keyboard("Nearly there");
		await page.user.click(document.querySelector("[data-kanban-comment-submit]")!);
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-kanban-comment]")?.textContent ?? "",
				/Nearly there\n\nsrc\/app\.ts:1 — not here/,
			),
		);
		await waitFor(() => assert.equal(boxNotes(), "", "the note went"));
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
