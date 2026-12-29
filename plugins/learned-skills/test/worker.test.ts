// The learned skills plugin on a session's worker: an agent script saves a draft skill, lists it and views it; the
// guidance section reaches the prompt.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	Request,
	SessionRequests,
	ThingsList,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { SkillsKind } from "../contract.ts";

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

/** The open asks of the session's agents, newest first, as the machine's owner reads them. */
async function asks() {
	const { rows } = await h.host.root(async (ctx) => {
		const requests = await ctx.get(SessionRequests, { session: h.session });
		return requests.page({ closed: false, limit: 20 }, ctx);
	}, context);
	return t.host.root(
		(ctx) =>
			Promise.all(
				rows.map(async ({ request }) => {
					const { type, input } = await (await ctx.get(Request, { request })).read!({}, ctx);
					return { type, input: input as Record<string, unknown> };
				}),
			),
		context,
		{ principal: await owner(t, context) },
	);
}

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

it("asks for a review once per draft and once per change, not again for a change to a draft", async () => {
	const script = async (code: string) => {
		h.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Done.")]),
		]);
		assert.equal((await h.ask("Go on.", context)).status, "done");
	};
	const patch = (skill: string, oldText: string, newText: string) =>
		`return await tools.learned_skills__tools__patch(${JSON.stringify({ skill, oldText, newText })});`;
	await script(
		'return await tools.learned_skills__tools__create({ name: "deploy", description: "Deploy it", body: "Run make." });',
	);
	const [first] = await asks();
	assert.equal(first!.type, "learned-skills.draft");
	assert.equal(first!.input.change, undefined);
	const skill = first!.input.skill as string;
	await script(patch(skill, "make", "make all"));
	assert.equal((await asks()).length, 1, "the draft changed under the ask that waits");

	await t.host.root(async (root) => {
		const things = await root.get(ThingsList, { workspace: PI_WORKSPACE, kind: SkillsKind.name, from: "" });
		const { rows } = await until(things.list, (list) => list.rows.length > 0, root);
		const store = await root.get(SkillsKind.contract, { workspace: PI_WORKSPACE, thing: rows[0]!.thing as never });
		await store.approve!({ skill }, root);
	}, context);
	await script(patch(skill, "make all", "make deploy"));
	const now = await asks();
	assert.equal(now.length, 2);
	const change = now.find((ask) => ask.input.change === "edit");
	assert.notEqual(change!.input.skill, skill);
	assert.equal(change!.input.name, "deploy");

	await script(`return await tools.learned_skills__tools__remove(${JSON.stringify({ skill })});`);
	assert.match(h.results().at(-1)!.text, /"status": ?"pending"/);
	assert.equal((await asks()).filter((ask) => ask.input.change === "remove").length, 1);
});
