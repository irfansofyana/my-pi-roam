// The Excalidraw plugin in a real Chromium on a real Pi, a scripted model answering in the session's own worker: a
// drawing shows while the agent writes it, moves into the chat without its app loading again, is edited over the whole
// window, is there as it was left after a reload, and the agent draws on from it. Against a stand-in for the hosted
// server. Needs a Chromium (`npm run test:browser`).

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { DRAW_TOOL } from "../contract.ts";
import { type StandIn, standIn } from "./hosted-stand-in.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const skip = process.env.PI_ROAM_BROWSER_TESTS === "1" ? false : "needs a Chromium: npm run test:browser";

const box = (id: string, x: number, label: string) => ({
	type: "rectangle",
	id,
	x,
	y: 200,
	width: 180,
	height: 90,
	roundness: { type: 3 },
	backgroundColor: "#a5d8ff",
	fillStyle: "solid",
	label: { text: label, fontSize: 20 },
});
const DRAWING = [
	{ type: "cameraUpdate", width: 800, height: 600, x: 0, y: 0 },
	box("one", 60, "Browser"),
	box("two", 310, "Server"),
	box("three", 560, "Database"),
];
const draw = (elements: unknown) => callAnswer(DRAW_TOOL, { elements: JSON.stringify(elements) });

/** The model's answers, in turn: two to each message. */
const SCRIPT = [
	draw(DRAWING),
	"There it is.",
	draw([{ type: "restoreCheckpoint", id: "drawing1" }, box("four", 60, "Cache")]),
	"Added the cache.",
	callAnswer(DRAW_TOOL, { elements: '[{"type":"rectangle"' }),
	"That failed.",
];

/**
 * A plugin that has the scripted model write at a pace a page can follow, in a folder of its own: it answers at once,
 * each piece (about sixteen characters) handed on in a microtask by pi-ai's `scheduleChunk`; here that waits.
 */
async function slowModel(): Promise<string> {
	const folder = await mkdtemp(join(await realpath(tmpdir()), "excalidraw-slow-model-"));
	const manifest = { name: "slow-model", version: "0.1.0", title: "Slow model", description: "For tests." };
	await writeFile(join(folder, "plugin.json"), JSON.stringify(manifest));
	await writeFile(
		join(folder, "worker.ts"),
		`import { defineFacet } from "@earendil-works/pi-roam/v1";
export default defineFacet(() => {
	const real = globalThis.queueMicrotask;
	globalThis.queueMicrotask = (step) => {
		if (new Error().stack?.includes("scheduleChunk")) setTimeout(step, 40);
		else real(step);
	};
});
`,
	);
	return folder;
}

/** What the frames told the page, kept on it by a script of the test's own. */
const said = (key: string) => `(window.said ?? []).filter((one) => one.${key} !== undefined)`;

describe("excalidraw in a browser", { skip, timeout: 60_000 }, () => {
	let hosted: StandIn;
	let p: OpenedPage;
	let slow: string;
	let chat: string;
	before(async () => {
		hosted = standIn();
		slow = await slowModel();
		p = await openPage(
			{
				plugins: [ROOT, slow, TEST_MODEL_PROVIDER],
				as: owner,
				viewport: { width: 1200, height: 900, phone: false },
			},
			context,
		);
		await p.browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `if (top === window) { window.said = []; addEventListener("message", ({ data }) => { if (data?.method === "notifications/message") window.said.push(data.params.data); }); }`,
		});
		const things = await thingsStore(p.server.host, context);
		const { person, name } = p.as;
		const by = { kind: "person", person, name } as const;
		const provider = await testModelProvider(p.server, { workspace: things.pi, by, script: SCRIPT }, context);
		const session = await things.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				name: "Chat",
				workspace: things.pi,
				input: { model: { provider, model: "faux-1", thinking: "off" } },
				by: { kind: "person", person },
			},
			context,
		);
		chat = `/at/w/${session}`;
		await p.open(chat);
	});
	after(async () => {
		await p?.close(context);
		hosted?.restore();
		if (slow !== undefined) await rm(slow, { recursive: true, force: true });
	});

	const read = <T>(expression: string) => p.browser.evaluate<T>(expression);
	const says = async (text: string) => {
		await p.browser.type("[data-composer-field]", text);
		await p.browser.enter();
	};
	const answered = (text: string) => p.browser.wait(`document.body.innerText.includes(${JSON.stringify(text)})`);

	it("shows a drawing as it is written and moves it into the chat, its app loaded once", async () => {
		await says("Draw it");
		await p.browser.wait("document.querySelector('[data-excalidraw-live] iframe') !== null");
		await p.browser.wait(`${said("partial")}.length > 2`);
		assert.equal(await read(`${said("whole")}.length`), 0, "still being written");
		await p.browser.wait("document.querySelector('[data-excalidraw-card] iframe') !== null");
		await p.browser.wait(`${said("drawing")}.length > 0`);
		assert.deepEqual(await read(`${said("whole")}.map((one) => one.whole)`), [
			["cameraUpdate", "one", "two", "three"],
		]);
		assert.equal(await read(`${said("loaded")}.length`), 1, "moved, not loaded again");
		await p.browser.wait("document.querySelector('[data-excalidraw-live]') === null");
		const { width, height } = await p.browser.box("[data-excalidraw-card]");
		assert.ok(Math.abs(width / height - 4 / 3) < 0.02, `4:3: ${width} x ${height}`);
		await answered("There it is.");
		assert.deepEqual(p.browser.errors, []);
	});

	it("is edited over the whole window, its link shown and not opened", async () => {
		await p.browser.click("[data-excalidraw-card] iframe");
		await p.browser.wait("document.querySelector('[data-excalidraw-done]') !== null");
		const { width, height } = await p.browser.box("[data-excalidraw-stage]");
		assert.deepEqual([width, height], [1200, 900]);
		await p.browser.wait(`${said("mode")}.some((one) => one.mode === "fullscreen")`);
		// A press right after the frame grew is lost: the browser still has it where it was.
		while (!(await read(`${said("saved")}.length > 0 && ${said("refused")}.length > 0`))) {
			await p.browser.click("[data-excalidraw-card] iframe");
			await new Promise((done) => setTimeout(done, 300));
		}
		assert.equal(await read(`${said("saved")}[0].saved.isError ?? false`), false);
		assert.equal(await read(`${said("refused")}[0].refused.isError`), true, "the app draws nothing by itself");
		const link = await read<string>("document.querySelector('[data-excalidraw-link]').innerText");
		assert.match(link, /https:\/\/excalidraw\.com\/#json=abc/);
		await p.browser.click("[data-excalidraw-done]");
		await p.browser.wait("document.querySelector('[data-excalidraw-done]') === null");
		assert.equal(await read(`${said("loaded")}.length`), 1, "still the one app");
		assert.deepEqual(p.browser.errors, []);
	});

	it("shows the drawing as it was left after a reload", async () => {
		await p.open(chat);
		await p.browser.wait(`${said("drawing")}.length > 0`);
		const [shown] = await read<string[][]>(`${said("whole")}.map((one) => one.whole)`);
		assert.equal(shown?.[0], "cameraUpdate", "with a camera over it: the editor's elements have none");
		assert.deepEqual(shown?.slice(1), ["one", "two", "three", "mine"]);
		assert.deepEqual(p.browser.errors, []);
	});

	it("is drawn on from what the person left", async () => {
		await says("Add a cache");
		await answered("Added the cache.");
		await p.browser.wait(`${said("drawing")}.some((one) => one.drawing === "drawing2")`);
		const kept = hosted.checkpoints.get("drawing2")?.map((one) => one.id);
		assert.deepEqual(kept, ["one", "two", "three", "mine", "four"]);
		assert.deepEqual(p.browser.errors, []);
	});

	it("shows no drawing for a call that failed", async () => {
		await says("Draw it badly");
		await answered("That failed.");
		await p.browser.wait("document.querySelector('[data-excalidraw-live]') === null");
		assert.equal(await read("document.querySelectorAll('[data-excalidraw-card]').length"), 2);
		assert.deepEqual(p.browser.errors, []);
	});
});
