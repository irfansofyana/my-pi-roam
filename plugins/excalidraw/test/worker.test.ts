// The Excalidraw plugin on a session's worker: the agent reads the format, draws, sees what a person changed and draws
// on from it; a refusal reaches it as words it can act on.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type JsonObject } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { DRAW_TOOL, type DrawingsId, DrawingsKind, EDITS_TOOL, GUIDE_TOOL } from "../contract.ts";
import { type StandIn, standIn } from "./hosted-stand-in.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let hosted: StandIn;
let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	hosted = standIn();
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		hosted.restore();
	}
});

/** Has the agent call `tool`; what it was answered. */
async function agent(tool: string, args: JsonObject) {
	h.respond([
		fauxAssistantMessage([fauxToolCall(tool, args)], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("go on", context)).status, "done");
	return h.results().at(-1)!;
}

it("reads the format in our tools' names, draws, and draws on from a drawing", async () => {
	assert.equal((await agent(GUIDE_TOOL, {})).text, `# Elements\nCall ${GUIDE_TOOL} once, then ${DRAW_TOOL}.`);
	assert.ok(h.sections().has("excalidraw"), "the guidance reaches the prompt");
	const box = { type: "rectangle", id: "box", x: 0, y: 0, width: 100, height: 50, label: { text: "Start" } };
	const drawn = await agent(DRAW_TOOL, { elements: JSON.stringify([box]) });
	assert.equal(drawn.isError, false);
	const id = /Its id is "([^"]+)"/.exec(drawn.text)![1]!;
	assert.match(drawn.text, new RegExp(`"type":"restoreCheckpoint","id":"${id}"`));
	const edits = await agent(EDITS_TOOL, { id });
	assert.match(edits.text, /has not changed this drawing/);
	assert.match(edits.text, /rectangle box at \(0,0\) 100x50 "Start"/);
	const next = [
		{ type: "restoreCheckpoint", id },
		{ type: "text", id: "more", x: 0, y: 80, text: "More" },
	];
	const second = await agent(DRAW_TOOL, { elements: JSON.stringify(next) });
	const secondId = /Its id is "([^"]+)"/.exec(second.text)![1]!;
	assert.match((await agent(EDITS_TOOL, { id: secondId })).text, /rectangle box .*\ntext more /);
	const made = hosted.calls.filter(({ name }) => name === "create_view");
	assert.equal(made.length, 2);
});

it("tells the agent what the person changed", async () => {
	const box = { type: "rectangle", id: "box", x: 0, y: 0, width: 100, height: 50 };
	const id = /Its id is "([^"]+)"/.exec((await agent(DRAW_TOOL, { elements: JSON.stringify([box]) })).text)![1]!;
	const things = await thingsStore(t.host, context);
	const places = await things.placesIn(h.workspace, context);
	const rows = await Promise.all(places.map(({ thing }) => things.thing(thing, context)));
	const thing = rows.find((row) => row?.kind === DrawingsKind.name);
	await t.host.root(async (ctx) => {
		const drawings = await ctx.get(DrawingsKind.contract, {
			workspace: h.workspace,
			thing: thing!.thing as DrawingsId,
		});
		await drawings.save!({ id, elements: JSON.stringify([{ ...box, x: 300 }]) }, ctx);
		await drawings.note!({ id, view: "one", text: "Moved: rectangle box" }, ctx);
	}, context);
	const { text } = await agent(EDITS_TOOL, { id });
	assert.match(text, /changed this drawing by hand\.\nMoved: rectangle box/);
	assert.match(text, /rectangle box at \(300,0\)/);
});

it("tells the agent why it could not draw", async () => {
	const cut = await agent(DRAW_TOOL, { elements: '[{"type":"rectangle"' });
	assert.equal(cut.isError, true);
	assert.match(cut.text, /JSON text of an array/);
	const gone = await agent(EDITS_TOOL, { id: "nothing" });
	assert.equal(gone.isError, true);
	assert.match(gone.text, /no drawing "nothing"/);
});
