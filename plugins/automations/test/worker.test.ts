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

it("lets an agent make and list a scheduled automation from a script", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const made = await tools.automations__tools__make({ name: "Reminder", prompt: "Ping me", trigger: { kind: "schedule", rule: { kind: "interval", minutes: 15 } } }); ' +
						"const list = await tools.automations__tools__list({}); " +
						"return { made, count: list.automations.length };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Made the reminder.")]),
	]);
	const answer = await h.ask("Every 15 minutes remind me to ping.", context);
	assert.equal(answer.status, "done");
	const text = h.results()[0]?.text ?? "";
	assert.match(text, /Reminder/);
	assert.match(text, /"count":1/);
	const json = JSON.parse(text.slice(text.indexOf("Output:\n") + "Output:\n".length));
	assert.equal(json.count, 1);
	assert.ok(json.made.status.expiresAt > Date.now() + 29 * 86_400_000);
});
