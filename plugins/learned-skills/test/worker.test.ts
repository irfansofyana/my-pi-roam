// The learned skills plugin on a session's worker: an agent script saves a draft skill, lists it and views it; the
// guidance section reaches the prompt.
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

it("stages a skill draft from a script, lists it and loads it", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const created = await tools.learned_skills__tools__create({ name: "deploy-staging", description: "Deploy the API to staging", body: "## Procedure\\n1. Run make deploy" }); ' +
						"const listed = await tools.learned_skills__tools__list({}); " +
						"const viewed = await tools.learned_skills__tools__view({ skill: created.skill.id }); " +
						"return { created, listed, viewed };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Saved the skill draft.")]),
	]);
	const result = await h.ask("/learn how to deploy staging", context);
	assert.equal(result.status, "done");
	const text = h
		.results()
		.map((entry) => entry.text)
		.join("\n");
	assert.match(text, /"status": ?"pending"/);
	assert.match(text, /"name": ?"deploy-staging"/);
	assert.match(text, /## Procedure/);
	assert.ok(h.sections().has("skills_guidance"), "the skills guidance section reaches the prompt");
});
