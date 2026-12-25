// The memory plugin on a session's worker: an agent script saves a memory draft (review mode), lists it, and the
// prompt carries the memory guidance.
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

it("stages a memory draft from a script and lists it", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const added = await tools.memory__tools__add({ text: "Prefers concise answers", target: "user", type: "preference" }); ' +
						"const listed = await tools.memory__tools__list({}); " +
						"return { added, listed };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Saved the draft.")]),
	]);
	const result = await h.ask("Remember that I prefer concise answers.", context);
	assert.equal(result.status, "done");
	const text = h
		.results()
		.map((entry) => entry.text)
		.join("\n");
	assert.match(text, /"status": ?"pending"/);
	assert.match(text, /"text": ?"Prefers concise answers"/);
	assert.match(text, /"pending": ?\[/);
	const sections = h.sections();
	assert.ok(sections.has("memory_guidance"), "the memory guidance section reaches the prompt");
});
