// GenUI's tools on a session's worker: what the prompt says of them, and a form or chart that can't be shown refused
// with what to change. How a form's answer comes back: `e2e.test.ts`.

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

const resultsText = () =>
	h
		.results()
		.map((entry) => entry.text)
		.join("\n");

/** One call of `tool`, then a last word. */
function calls(tool: string, args: Record<string, unknown>): void {
	h.respond([
		fauxAssistantMessage([fauxToolCall(tool, args as never)], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
}

it("refuses a form and a chart that can't be shown, with what to change", async () => {
	calls("ask_form", { title: "T", fields: [{ id: "a", label: "A", kind: "choice" }] });
	await h.ask("Ask.", context);
	assert.match(resultsText(), /"A" needs at least two options/);
	assert.match(h.sections().get("genui") ?? "", /`ask_form`[\s\S]*`show_chart`/);
	calls("show_chart", { type: "line", title: "T", labels: ["a", "b"], series: [{ name: "s", values: [1] }] });
	await h.ask("Draw.", context);
	assert.match(resultsText(), /1 values for 2 labels/);
	calls("show_chart", { type: "bar", title: "T", labels: ["a"], series: [{ name: "s", values: [1] }] });
	await h.ask("Draw again.", context);
	assert.match(resultsText(), /Drew the chart/);
});
