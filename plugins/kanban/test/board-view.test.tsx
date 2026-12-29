// The board page on page stand-ins: columns and cards render live, a blocked card says why, a card opens its panel
// with description and comments, the new-card form calls the board's create method, and a viewer gets no controls.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInValue,
	standIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import threadsWeb from "../../threads/web.tsx";
import {
	BoardKind,
	BoardView,
	type Card,
	type Config,
	FIRST_CONFIG,
	FIRST_STATUSES,
	type Status,
} from "../contract.ts";
import kanbanWeb from "../web.tsx";

const pi = ids.workspace("pi");
const board = ids.thing("b1", BoardKind);
const NOW = 1_800_000_000_000 as EpochMs;

function Page() {
	return <PageView current page={usePageView()} />;
}

function card(overrides: Partial<Card> = {}): Card {
	return {
		id: "c1",
		number: 1,
		title: "First card",
		description: "Write the plan.",
		status: "backlog",
		order: 1024,
		labels: ["planning"],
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
		comments: [
			{ id: "m1", author: { kind: "person", id: ids.person("anna"), name: "Anna" }, text: "Looks clear.", at: NOW },
		],
		...overrides,
	};
}

let page: PageStandIns;
let dropped: string[] = [];
/** What the comment box sent: its words and its files. */
let said: { readonly text: string; readonly files: readonly string[] | undefined }[] = [];
let cards: StandInValue<Card[]>;
let created: Card[];
/** Every start, stop and land the page asked for, as `method card`. */
let asked: string[] = [];

/** Replaces one card in the stand-in's list. */
function replace(next: Card): Card {
	cards.set(cards.value.map((each) => (each.id === next.id ? next : each)));
	return next;
}

beforeEach(async () => {
	dropped = [];
	said = [];
	created = [];
	asked = [];
	const statuses = standInValue<Status[]>([...FIRST_STATUSES]);
	const config = standInValue<Config>(FIRST_CONFIG);
	cards = standInValue<Card[]>([
		card(),
		card({
			id: "c2",
			number: 2,
			title: "Blocked card",
			description: "",
			status: "backlog",
			order: 2048,
			blockedBy: ["c1"],
			comments: [],
		}),
	]);
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: board, kind: BoardKind.name, name: "Sprint", ticks: ["read", "write"] }],
			},
			serve: [
				standIn(BoardKind, ({ self }) => ({
					config: () => config.watch(self),
					statuses: () => statuses.watch(self),
					cards: () => cards.watch(self),
					configure: async (change) => {
						const next = { ...config.value, ...change };
						config.set(next);
						return next;
					},
					create: async (input) => {
						const made = card({
							id: "c3",
							number: 3,
							title: input.title,
							description: input.description ?? "",
							labels: input.labels ?? [],
							blockedBy: input.blockedBy ?? [],
							comments: [],
						});
						created.push(made);
						cards.set([...cards.value, made]);
						return made;
					},
					edit: async ({ card: id, ...change }) => {
						const before = cards.value.find((each) => each.id === id)!;
						return replace({
							...before,
							title: change.title ?? before.title,
							description: change.description ?? before.description,
							labels: change.labels ?? before.labels,
							blockedBy: change.blockedBy ?? before.blockedBy,
						});
					},
					move: async ({ card: id, status }) => {
						const before = cards.value.find((each) => each.id === id)!;
						return replace({ ...before, status });
					},
					comment: async ({ card: id, text, files }) => {
						said.push({ text, files });
						const before = cards.value.find((each) => each.id === id)!;
						return replace({
							...before,
							comments: [
								...before.comments,
								{
									id: `m-${before.comments.length + 1}`,
									author: { kind: "person", id: ids.person("anna"), name: "Anna" },
									text,
									at: NOW,
									...(files === undefined ? {} : { files }),
								},
							],
						});
					},
					start: async ({ card: id }) => {
						asked.push(`start ${id}`);
						return cards.value.find((each) => each.id === id)!;
					},
					changes: async () => ({
						branch: "card/7-with-changes",
						base: "main",
						files: [
							{ path: "README.md", additions: 1, deletions: 0, status: " M" },
							{ path: "src/app.ts", additions: 2, deletions: 1, status: " M" },
						],
						patch: [
							"diff --git a/README.md b/README.md",
							"index 111..222 100644",
							"--- a/README.md",
							"+++ b/README.md",
							"@@ -1 +1,2 @@",
							" hello",
							"+hello",
							"diff --git a/src/app.ts b/src/app.ts",
							"index 333..444 100644",
							"--- a/src/app.ts",
							"+++ b/src/app.ts",
							"@@ -1 +1,2 @@",
							"-old line",
							"+added line",
							"",
						].join("\n"),
						truncated: false,
					}),
					beginAttachment: async () => ({ attachment: "a1", parts: 1 }),
					putAttachmentPart: async () => null,
					dropAttachment: async ({ attachment }) => {
						dropped.push(attachment);
						return null;
					},
					attachments: async () => [
						{
							attachment: "a1",
							card: "c7",
							name: "shot.png",
							type: "image/png",
							size: 2048,
							checksum: "abc",
							parts: 0,
							createdAt: 1 as never,
							author: { kind: "person", id: ids.person("anna"), name: "Anna" },
						},
					],
					attachmentPart: async () => "",
					reviews: async () => [],
					land: async ({ card: id }) => {
						asked.push(`land ${id}`);
						return cards.value.find((each) => each.id === id)!;
					},
					finish: async ({ card: id }) => cards.value.find((each) => each.id === id)!,
					ready: async ({ card: id }) => cards.value.find((each) => each.id === id)!,
					progress: async ({ card: id, text }) =>
						replace({ ...cards.value.find((each) => each.id === id)!, progress: text }),
					block: async ({ card: id, blockedBy }) => {
						const before = cards.value.find((each) => each.id === id)!;
						return replace({ ...before, blockedBy: [...before.blockedBy, ...blockedBy] });
					},
					stop: async ({ card: id }) => cards.value.find((each) => each.id === id)!,
					archive: async ({ card: id, archived }) => {
						const before = cards.value.find((each) => each.id === id)!;
						return replace({ ...before, archived });
					},
				})),
			],
			builtIns: ["things", "coding", "home"],
			facets: [
				{ name: "kanban", facet: kanbanWeb },
				{ name: "threads", facet: threadsWeb },
			],
			address: `/w/${pi}/t/${board}?view=${BoardView}`,
		},
		context,
	);
	page.render(<Page />);
});

afterEach(() => page.close(context));

describe("the board page", () => {
	it("shows the columns and cards, opens a blocked card with its description and comments", async () => {
		await page.screen.findByText("First card");
		await page.screen.findByText("Blocked card");
		assert.equal(document.querySelectorAll("[data-kanban-column]").length, 4);
		assert.match(document.querySelector("[data-kanban-summary]")?.textContent ?? "", /2 cards in 4 columns/);
		assert.match(document.querySelector("[data-kanban-card='c2']")?.textContent ?? "", /Blocked by #1/);
		await page.user.click(document.querySelector("[data-kanban-card='c2']")!);
		await page.screen.findByText("No description.");
		assert.match(document.querySelector("[data-kanban-card-panel='c2']")?.textContent ?? "", /Blocked by #1/);
		assert.match(document.querySelector("[data-kanban-card-panel='c2']")?.textContent ?? "", /Comments \(0\)/);
		assert.deepEqual(page.errors, []);
	});

	it("creates a card from the new-card form and opens it", async () => {
		await page.screen.findByText("First card");
		await page.user.click(page.screen.getByRole("button", { name: "New card" }));
		await page.screen.findByText("Add card");
		await page.user.type(document.querySelector("[data-kanban-new-title]")!, "Ship it");
		await page.user.type(document.querySelector("[data-kanban-new-description]")!, "Check the release");
		await page.user.click(page.screen.getByRole("button", { name: "Add card" }));
		await waitFor(() => assert.equal(created.length, 1));
		assert.equal(created[0]?.title, "Ship it");
		assert.equal(created[0]?.description, "Check the release");
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-card-panel='c3']") !== null));
		assert.match(document.querySelector("[data-kanban-card-panel='c3']")?.textContent ?? "", /Ship it/);
		assert.deepEqual(page.errors, []);
	});

	it("lays a card's patch side by side when asked", async () => {
		cards.set([card({ id: "c9", number: 9, title: "Side by side", status: "working", worktree: "/tmp/worktree" })]);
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
		assert.deepEqual(page.errors, []);
	});

	it("lists a card's files and drops one on request", async () => {
		cards.set([card({ id: "c8", number: 8, title: "Carries a file", status: "backlog" })]);
		await page.screen.findByText("Carries a file");
		await page.user.click(document.querySelector("[data-kanban-card='c8']")!);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-kanban-attachment='a1']") !== null, "the file lists"),
		);
		assert.match(document.querySelector("[data-kanban-attachment='a1']")?.textContent ?? "", /shot\.png/);
		await page.user.click(document.querySelector("[data-kanban-attachment-drop='a1']")!);
		await waitFor(() => assert.deepEqual(dropped, ["a1"]));
		assert.deepEqual(page.errors, []);
	});

	it("sends a pasted picture and a picked file with a comment, and shows them in it", async () => {
		cards.set([card({ id: "c8", number: 8, title: "Talk here", status: "backlog", comments: [] })]);
		await page.screen.findByText("Talk here");
		await page.user.click(document.querySelector("[data-kanban-card='c8']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-comment-input]") !== null));
		// The test's page has no addresses for a file's picture.
		URL.createObjectURL ??= () => "blob:shot";
		URL.revokeObjectURL ??= () => {};
		const waiting = () => document.querySelectorAll("[data-kanban-waiting-file]");
		const box = document.querySelector("[data-kanban-comment-input]")!;
		const paste = new Event("paste", { bubbles: true, cancelable: true });
		const shot = new File(["png"], "shot.png", { type: "image/png" });
		Object.defineProperty(paste, "clipboardData", {
			value: { files: [shot], items: [], types: ["Files"], getData: () => "" },
		});
		await page.user.click(box);
		box.dispatchEvent(paste);
		await waitFor(() => assert.equal(waiting().length, 1, "the pasted picture waits"));
		assert.deepEqual(said, [], "nothing is sent before Send");
		const picker = document.querySelector("[data-kanban-composer] input[type=file]") as HTMLInputElement;
		await page.user.upload(picker, new File(["log"], "run.log", { type: "text/plain" }));
		await waitFor(() => assert.equal(waiting().length, 2, "the picked file waits"));
		await page.user.click(page.screen.getByRole("button", { name: "Remove run.log" }));
		assert.equal(waiting().length, 1);
		await page.user.click(document.querySelector("[data-kanban-comment-submit]")!);
		await waitFor(() => assert.deepEqual(said, [{ text: "", files: ["a1"] }]));
		await waitFor(() => assert.equal(waiting().length, 0, "the box empties"));
		const elsewhere = new Event("paste", { bubbles: true, cancelable: true });
		Object.defineProperty(elsewhere, "clipboardData", { value: { files: [shot] } });
		document.querySelector("[data-kanban-card-panel] h3, [data-kanban-card-panel] h2")!.dispatchEvent(elsewhere);
		await waitFor(() => assert.equal(waiting().length, 1, "a paste anywhere in the card joins the comment"));
		await waitFor(() =>
			assert.ok(document.querySelector("[data-kanban-comment] [data-kanban-attachment='a1']") !== null),
		);
		assert.equal(document.querySelector("[data-kanban-attachments] [data-kanban-attachment]"), null, "shown once");
		assert.deepEqual(page.errors, []);
	});

	it("shows a card's changes on request, a file's patch when picked", async () => {
		cards.set([
			card({
				id: "c7",
				number: 7,
				title: "With changes",
				status: "working",
				worktree: "/tmp/worktree",
				branch: "card/7-with-changes",
			}),
		]);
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
		await page.user.type(page.screen.getByLabelText("Your note"), "this should not be here{Enter}");
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-notes]") !== null, "the note is listed"));
		await page.user.click(document.querySelector("[data-kanban-notes-to-comment]")!);
		const comment = document.querySelector("[data-kanban-comment-input]");
		assert.match(comment?.textContent ?? "", /src\/app\.ts:1 — this should not be here/);
		assert.deepEqual(page.errors, []);
	});

	it("captures a thought in one field, first line as the title", async () => {
		cards.set([]);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-kanban-capture]") !== null, "the capture field shows"),
		);
		const field = document.querySelector("[data-kanban-capture]")!;
		await page.user.type(field, "Fix the header");
		await page.user.type(field, "{Shift>}{Enter}{/Shift}Details for the doer.");
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(created.length, 1));
		assert.equal(created[0]?.title, "Fix the header");
		assert.equal(created[0]?.description, "Details for the doer.");
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-card-panel='c3']") !== null));
		assert.deepEqual(page.errors, []);
	});

	it("lists what needs a person above the columns and opens a card from it", async () => {
		cards.set([
			card({ id: "c1", number: 1, title: "Broke the build", problem: "git worktree add failed", status: "backlog" }),
			card({
				id: "c2",
				number: 2,
				title: "Went silent",
				status: "working",
				progress: "Reading files",
				session: ids.session("agent"),
				progressAt: (Date.now() - 20 * 60_000) as EpochMs,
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
		assert.deepEqual(page.errors, []);
	});

	it("marks a working card quiet when its progress line is old", async () => {
		cards.set([
			card({
				id: "c9",
				number: 9,
				title: "Slow one",
				status: "working",
				progress: "Reading files",
				session: ids.session("agent"),
				progressAt: (Date.now() - 20 * 60_000) as EpochMs,
			}),
		]);
		await page.screen.findByText("Slow one");
		await page.user.click(document.querySelector("[data-kanban-card='c9']")!);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-kanban-card-quiet]") !== null, "the quiet line shows"),
		);
		assert.match(document.querySelector("[data-kanban-card-quiet]")?.textContent ?? "", /Quiet since/);
		assert.deepEqual(page.errors, []);
	});

	it("removes write controls when the board is read only", async () => {
		await page.screen.findByText("First card");
		page.behavior.setTicks(board, ["read"]);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-new]") === null, "New card is gone"));
		await page.user.click(document.querySelector("[data-kanban-card='c1']")!);
		await page.screen.findByText("Write the plan.");
		assert.ok(document.querySelector("[data-kanban-edit]") === null, "no Edit button");
		assert.ok(document.querySelector("[data-kanban-archive]") === null, "no Archive button");
		assert.ok(document.querySelector("[data-kanban-comment-input]") === null, "no comment form");
		assert.deepEqual(page.errors, []);
	});

	it("starts a card from its tile, and offers Start again on a stopped one", async () => {
		cards.set([card(), card({ id: "c2", number: 2, title: "Stopped", status: "working", progress: "Stopped" })]);
		await page.screen.findByText("Stopped");
		await page.user.click(document.querySelector("[data-kanban-tile-start='c1']")!);
		await waitFor(() => assert.deepEqual(asked, ["start c1"]));
		assert.match(document.querySelector("[data-kanban-card='c2']")?.textContent ?? "", /No agent working/);
		await page.user.click(document.querySelector("[data-kanban-card='c2']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-start]") !== null, "Start is back"));
		assert.equal(document.querySelector("[data-kanban-stop]"), null, "nothing to stop");
		assert.deepEqual(page.errors, []);
	});

	it("takes a queued card out of the queue, and does not offer to start it twice", async () => {
		cards.set([card({ autoStart: true, progress: "Queued" })]);
		await waitFor(() => assert.match(document.body.textContent ?? "", /Queued: starts when an agent is free/));
		assert.equal(document.querySelector("[data-kanban-tile-start]"), null);
		await page.user.click(document.querySelector("[data-kanban-card='c1']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-unqueue]") !== null));
		assert.equal(document.querySelector("[data-kanban-start]"), null);
	});

	it("lands a card again after a failed landing, never restarts it", async () => {
		cards.set([
			card({ status: "review", worktree: "/tmp/w", branch: "card/1", problem: "The checks failed\nline two" }),
		]);
		await waitFor(() => assert.match(document.body.textContent ?? "", /The checks failed/));
		await page.user.click(document.querySelector("[data-kanban-card='c1']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-land]") !== null, "landing is offered"));
		assert.equal(document.querySelector("[data-kanban-start]"), null, "starting is not");
		await page.user.click(document.querySelector("[data-kanban-land]")!);
		await waitFor(() => assert.deepEqual(asked, ["land c1"]));
		assert.deepEqual(page.errors, []);
	});

	it("moves a dragged card, and refuses dropping unlanded work on Done", async () => {
		cards.set([card(), card({ id: "c2", number: 2, title: "Unlanded", status: "review", worktree: "/tmp/w" })]);
		await page.screen.findByText("Unlanded");
		const drag = async (id: string, column: string) => {
			const tile = document.querySelector(`[data-kanban-card='${id}']`)!.parentElement!;
			const dataTransfer = { effectAllowed: "", setData: () => undefined };
			fireEvent.dragStart(tile, { dataTransfer });
			await waitFor(() => assert.ok(tile.hasAttribute("data-dragging")));
			const target = document.querySelector(`[data-kanban-column='${column}']`)!;
			fireEvent.dragOver(target, { dataTransfer });
			fireEvent.drop(target, { dataTransfer });
		};
		await drag("c1", "working");
		await waitFor(() => assert.equal(cards.value[0]?.status, "working"));
		await drag("c2", "done");
		await waitFor(() => assert.match(document.body.textContent ?? "", /#2 has work that is not landed yet/));
		assert.equal(cards.value[1]?.status, "review");
		assert.deepEqual(page.errors, []);
	});

	it("filters the columns, and closes the open card with Escape", async () => {
		await page.screen.findByText("First card");
		await page.user.type(document.querySelector("[data-kanban-filter]")!, "blocked");
		await waitFor(() => assert.equal(document.querySelector("[data-kanban-card='c1']"), null));
		await page.user.click(document.querySelector("[data-kanban-card='c2']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-kanban-card-panel='c2']") !== null));
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(document.querySelector("[data-kanban-card-panel]"), null));
	});
});
