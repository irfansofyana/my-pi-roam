// The Todos plugin on a session's worker: the model plans with the direct `update_todos` tool (its result names the
// revision), the prompt section reaches it, an invalid list is refused with a reason, and a call inside a code-mode
// script saves the same list.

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

it("lets the model plan with the direct update_todos tool and carries the prompt section", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("update_todos", {
					steps: [
						{ text: "Read the code", status: "in_progress", note: "going" },
						{ text: "Run the tests", status: "pending" },
					],
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Planned.")]),
	]);
	const result = await h.ask("plan the work", context);
	assert.equal(result.status, "done");
	assert.match(resultsText(), /Todo list saved \(revision 1\): 0 of 2 completed; in progress: "Read the code"/);
	assert.ok(h.sections().has("todos"), "the todos guidance reaches the prompt");
});

it("refuses an invalid list with a reason the model can act on", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("update_todos", {
					steps: [
						{ text: "A", status: "in_progress" },
						{ text: "B", status: "in_progress" },
					],
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Let me fix that.")]),
	]);
	const result = await h.ask("plan it", context);
	assert.equal(result.status, "done");
	assert.match(resultsText(), /at most one step can be in_progress/);
});

it("saves the list when update_todos is called inside a code-mode script", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code: 'const saved = await tools.update_todos({ steps: [{ text: "From a script", status: "in_progress" }] }); return saved;',
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Saved.")]),
	]);
	const result = await h.ask("do it in a script", context);
	assert.equal(result.status, "done");
	assert.match(resultsText(), /Todo list saved \(revision 1\)/);
});
