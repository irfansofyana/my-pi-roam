// The board's tools on a session's worker: an agent script makes a board in its session, creates cards with a
// dependency, lists compact rows, comments and moves a card once its blocker is Done.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

function resultsText(): string {
	return h
		.results()
		.map((entry) => entry.text)
		.join("\n");
}

it("makes a board and cards from a script, lists them and moves a card after its blocker is Done", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const { board } = await tools.kanban__board__make({ name: "Sprint" }); ' +
						'const first = await tools.kanban__board__create({ board, title: "First card" }); ' +
						'const second = await tools.kanban__board__create({ board, title: "Second card", blockedBy: [first.id] }); ' +
						"const listed = await tools.kanban__board__cards({ board }); " +
						'const commented = await tools.kanban__board__comment({ board, card: second.id, text: "Ready when #1 is done." }); ' +
						'await tools.kanban__board__move({ board, card: first.id, status: "done" }); ' +
						'const moved = await tools.kanban__board__move({ board, card: second.id, status: "working" }); ' +
						"return { board, first: { number: first.number, status: first.status }, listed: listed.cards.length, " +
						"comment: commented.comments[0].text, moved: moved.status };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("The board is ready.")]),
	]);
	const result = await h.ask("Plan the work on a board.", context);
	assert.equal(result.status, "done");
	const text = resultsText();
	assert.match(text, /"listed": ?2/);
	assert.match(text, /"comment": ?"Ready when #1 is done\."/);
	assert.match(text, /"moved": ?"working"/);
});

it("refuses moving a blocked card inside a script with a reason the model can act on", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const { board } = await tools.kanban__board__make({ name: "Blocked" }); ' +
						'const first = await tools.kanban__board__create({ board, title: "First" }); ' +
						'const second = await tools.kanban__board__create({ board, title: "Second", blockedBy: [first.id] }); ' +
						'let error = ""; try { await tools.kanban__board__move({ board, card: second.id, status: "working" }); } ' +
						"catch (failure) { error = String(failure?.message ?? failure); } return { error };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("It is still blocked.")]),
	]);
	const result = await h.ask("Try moving the blocked card.", context);
	assert.equal(result.status, "done");
	assert.match(resultsText(), /blocked by #1/);
});

it("installs progress/block but refuses them when the session does not own the card", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const { board } = await tools.kanban__board__make({ name: "Ownership" }); ' +
						'const c = await tools.kanban__board__create({ board, title: "Not mine" }); ' +
						'let error = ""; try { await tools.kanban__board__progress({ board, card: c.id, text: "hi" }); } ' +
						"catch (failure) { error = String(failure?.message ?? failure); } return { error };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Ownership checked.")]),
	]);
	const result = await h.ask("Try reporting progress on an unowned card.", context);
	assert.equal(result.status, "done");
	assert.match(resultsText(), /own agent/);
});

it("puts a note on a file's line as a comment a person reads", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const { board } = await tools.kanban__board__make({ name: "Notes" }); ' +
						'const card = await tools.kanban__board__create({ board, title: "With notes" }); ' +
						'await tools.kanban__board__note({ board, card: card.id, path: "src/app.ts", line: 12, text: "this leaks the key" }); ' +
						"const read = await tools.kanban__board__card({ board, card: card.id }); " +
						"return { text: read.comments[0].text };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Noted.")]),
	]);
	const result = await h.ask("Note what is wrong on line 12.", context);
	assert.equal(result.status, "done");
	assert.match(resultsText(), /src\/app\.ts:12 — this leaks the key/);
});
