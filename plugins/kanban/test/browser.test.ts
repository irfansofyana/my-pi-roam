// The ways between the Kanban app and the coding app, in a real Chromium on a real Pi: back to the sessions, a card's board
// and a card's session, each with the coding rail beside it. Needs a Chromium (`npm run test:browser`).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type OpenedPage, openPage, owner, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { type BoardId, BoardKind } from "../contract.ts";
import { KanbanStore } from "../store.ts";
import { card } from "./card.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const THREADS = fileURLToPath(new URL("../../threads/", import.meta.url));
const skip = process.env.PI_ROAM_BROWSER_TESTS === "1" ? false : "needs a Chromium: npm run test:browser";

let p: OpenedPage;
let session: string;
let project: string;
let other: string;
let board: string;
let pi: string;
let repo: string;
before(async () => {
	if (skip !== false) return;
	p = await openPage(
		{ plugins: [ROOT, THREADS], as: owner, viewport: { width: 1500, height: 900, phone: false } },
		context,
	);
	// A repository, and a worktree of it with a changed file, for the card with changes.
	repo = mkdtempSync(join(tmpdir(), "kanban-browser-"));
	const [main, worktree] = [join(repo, "main"), join(repo, "card")];
	const git = (...args: string[]) => execFileSync("git", args, { cwd: main, stdio: "ignore" });
	mkdirSync(main);
	writeFileSync(join(main, "app.ts"), "one\ntwo\nthree\nfour\n");
	git("init", "-q", "-b", "main");
	git("add", ".");
	git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "first");
	git("worktree", "add", "-q", "-b", "card/3", worktree);
	writeFileSync(join(worktree, "app.ts"), "first\nsecond\nthird\nfourth\n");
	const { host } = p.server;
	const things = await thingsStore(host, context);
	const by = { kind: "system", as: "owner" } as const;
	pi = things.pi;
	const shop = await things.makeWorkspace(
		{ kind: Project.name, name: "Shop", workspace: things.pi, input: { folder: main }, by },
		context,
	);
	session = await things.makeWorkspace(
		{ kind: SessionWorkspace.name, name: "Agent", workspace: shop, input: {}, by },
		context,
	);
	project = shop;
	other = await things.makeWorkspace(
		{ kind: Project.name, name: "Blog", workspace: things.pi, input: { folder: "/tmp" }, by },
		context,
	);
	const sprint = (await things.make(
		{ kind: BoardKind.name, name: "Sprint", workspace: shop, input: {}, by },
		context,
	)) as BoardId;
	board = sprint;
	await host.root(async (root) => {
		const store = await root.get(KanbanStore, {});
		for (const body of [
			card({ id: "c1", title: "Broke the build", problem: "git failed" }),
			card({ id: "c2", number: 2, title: "At work", status: "working", session: session as never }),
			card({ id: "c3", number: 3, title: "Has changes", status: "working", branch: "card/3", worktree }),
		]) {
			await store.addCard({ board: sprint, body }, root);
			await store.putCard({ board: sprint, card: body.id, body }, root);
		}
	}, context);
});
after(async () => {
	await p?.close(context);
	if (repo !== undefined) rmSync(repo, { recursive: true, force: true });
});

/** Opens the Kanban app by its address. */
async function openKanban(): Promise<void> {
	await p.open("/?app=kanban.todo");
	await p.browser.wait("document.querySelector('[data-kanban-app]') !== null");
}

/** Until the coding app shows, its rail (which holds the way to Kanban) beside what opened. */
const inCoding = () =>
	p.browser.wait(
		"document.querySelector('[data-kanban-app]') === null && document.querySelector('[data-kanban-rail-open]') !== null",
	);

it("goes back to the coding app from the Kanban app", { skip, timeout: 60_000 }, async () => {
	await openKanban();
	await p.browser.click("[data-kanban-to-coding]");
	await inCoding();
	assert.deepEqual(p.browser.errors, []);
});

it("opens a card on its board beside the coding rail", { skip, timeout: 60_000 }, async () => {
	await openKanban();
	await p.browser.wait("document.querySelector('[data-kanban-app-card]') !== null");
	await p.browser.evaluate("document.querySelector('[data-kanban-app-card]').click()");
	await inCoding();
	await p.browser.wait("document.querySelector('[data-kanban-card-panel]') !== null");
	assert.deepEqual(p.browser.errors, []);
});

it("widens the open card as its border is dragged", { skip, timeout: 60_000 }, async () => {
	await openKanban();
	await p.browser.wait("document.querySelector('[data-kanban-app-card]') !== null");
	await p.browser.evaluate("document.querySelector('[data-kanban-app-card]').click()");
	await p.browser.wait("document.querySelector('[data-kanban-splitter]') !== null");
	const box = () =>
		p.browser.evaluate<{ x: number; y: number; width: number }>(
			"(({ x, y, width }) => ({ x, y, width }))(document.querySelector('[data-kanban-card-panel]').getBoundingClientRect())",
		);
	const before = await box();
	await p.browser.drag("[data-kanban-splitter]", before.x - 120, before.y + 100);
	const after = await box();
	assert.ok(Math.abs(after.width - before.width - 120) < 12, `${before.width} became ${after.width}`);
	assert.equal(Math.round(after.x + after.width), Math.round(before.x + before.width), "its other end stays");
	assert.deepEqual(p.browser.errors, []);
});

it("opens a card's session itself from its panel", { skip, timeout: 60_000 }, async () => {
	await p.open(`/w/${pi}/${project}/t/${board}/-/card/c2?app=pi.coding.app`);
	const link = `[...document.querySelectorAll('[data-kanban-card-panel] a')].find((one) => one.textContent === "Open session")`;
	await p.browser.wait(`${link} !== undefined`);
	await p.browser.evaluate(`${link}.click()`);
	await p.browser.wait(`location.pathname.endsWith(${JSON.stringify(session)})`);
	await inCoding();
	assert.deepEqual(p.browser.errors, []);
});

const rail = (to: string) => `document.querySelector('[data-kanban-rail-open="${to}"]') !== null`;

it(
	"goes from a session straight to its project's board, and to the last one from no project",
	{
		skip,
		timeout: 60_000,
	},
	async () => {
		await p.open(`/w/${pi}/${project}/${session}?app=pi.coding.app`);
		await p.browser.wait(rail(board));
		await p.browser.click("[data-kanban-rail-open]");
		await p.browser.wait("document.querySelector('[data-kanban-board]') !== null");
		await p.open("/?app=pi.coding.app");
		await p.browser.wait(rail(board));
		// A project with no board of its own is offered one, not shown another's.
		await p.open(`/w/${pi}/${other}?app=pi.coding.app`);
		await p.browser.wait(rail(""));
		await p.browser.click("[data-kanban-rail-open]");
		await p.browser.wait(`document.querySelector('[data-kanban-app-without="${other}"]') !== null`);
		assert.deepEqual(p.browser.errors, []);
	},
);

it("follows the person's moves within the page", { skip, timeout: 60_000 }, async () => {
	await p.open(`/w/${pi}/${other}?app=pi.coding.app`);
	await p.browser.wait(rail(""));
	await p.browser.evaluate(
		`(() => { const a = document.createElement("a"); a.href = "/w/${pi}/${project}?app=pi.coding.app"; document.body.append(a); a.click(); a.remove(); })()`,
	);
	await p.browser.wait(rail(board));
	assert.deepEqual(p.browser.errors, []);
});

it("opens a board's settings over the board, and all boards from its name", { skip, timeout: 60_000 }, async () => {
	await p.open(`/w/${pi}/${project}/t/${board}?app=pi.coding.app`);
	await p.browser.wait("document.querySelector('[data-kanban-board-settings]') !== null");
	await p.browser.click("[data-kanban-board-settings]");
	await p.browser.wait("document.querySelector('[data-kanban-setting=\"at-once\"]') !== null");
	assert.ok(await p.browser.evaluate("document.querySelector('[data-kanban-columns]') !== null"), "the board stays");
	await p.open(`/w/${pi}/${project}/t/${board}?app=pi.coding.app`);
	await p.browser.wait("document.querySelector('[data-kanban-switch]') !== null");
	await p.browser.click("[data-kanban-switch]");
	await p.browser.wait(`document.querySelector('[data-kanban-switch-to="${board}"]') !== null`);
	await p.browser.click("[data-kanban-switch-all]");
	await p.browser.wait("document.querySelector('[data-kanban-app-board]') !== null");
	assert.deepEqual(p.browser.errors, []);
});

it("notes the lines dragged over, and the code selected on one side", { skip, timeout: 60_000 }, async () => {
	await p.open(`/w/${pi}/${project}/t/${board}/-/card/c3/changes?app=pi.coding.app`);
	const number = (on: string, line: number) => `[data-kanban-note-line="${on}:${line}"]`;
	const code = (on: string, line: number) => `${number(on, line)} ~ * [data-at]`;
	await p.browser.wait(`document.querySelector('${number("new", 4)}') !== null`);
	// The coloring draws the lines anew, and would take a selection made before it with it.
	await p.browser.wait("document.querySelector('[data-at] span[style]') !== null");
	const at = (selector: string, along: number) =>
		p.browser.evaluate<readonly [number, number]>(
			`(({ left, top, height }) => [left + ${along}, top + height / 2])(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`,
		);
	const drag = async (stops: readonly (readonly [number, number])[]) => {
		const send = (type: string, [x, y]: readonly [number, number], buttons: number) =>
			p.browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });
		await send("mousePressed", stops[0]!, 1);
		for (const stop of stops.slice(1)) await send("mouseMoved", stop, 1);
		await send("mouseReleased", stops.at(-1)!, 0);
	};
	const write = async (text: string) => {
		await p.browser.wait("document.querySelector('[data-kanban-note-form] textarea') !== null");
		await p.browser.call("Input.insertText", { text });
		await p.browser.click("[data-kanban-note-save]");
		await p.browser.wait("document.querySelector('[data-kanban-note-form]') === null");
	};
	const notes = () =>
		p.browser.evaluate<readonly string[]>(
			"[...document.querySelectorAll('[data-kanban-note]')].map((one) => one.dataset.kanbanNote)",
		);

	await drag([await at(number("new", 1), 4), await at(number("new", 2), 4), await at(number("new", 3), 4)]);
	await write("Over the numbers");
	assert.deepEqual(await notes(), ["app.ts:1–3"]);

	await p.browser.evaluate(
		"[...document.querySelectorAll('[data-kanban-changes-page] button')].find((one) => one.textContent === 'Side by side').click()",
	);
	await p.browser.wait("document.querySelector('[data-half=\"old\"] [data-at] span[style]') !== null");
	await drag([await at(code("old", 2), 2), await at(code("old", 3), 10), await at(code("old", 4), 20)]);
	await p.browser.wait("document.querySelector('[data-kanban-note-selected]') !== null");
	assert.doesNotMatch(await p.browser.evaluate<string>("getSelection().toString()"), /second|third/, "one side alone");
	await p.browser.click("[data-kanban-note-selected]");
	await write("Over the code");
	assert.deepEqual([...(await notes())].sort(), ["app.ts:1–3", "app.ts:2–4"]);
	assert.deepEqual(p.browser.errors, []);
});
