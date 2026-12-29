// The memory plugin on a session's worker: an agent script saves a memory draft (review mode), lists it, and the
// prompt carries the memory guidance.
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
import { MemoryKind, MemoryToolsKind } from "../contract.ts";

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
	const [ask, ...more] = await asks();
	assert.equal(more.length, 0);
	assert.equal(ask!.type, "memory.draft");
	assert.equal(ask!.input.text, "Prefers concise answers");
	assert.equal(ask!.input.workspace, h.workspace);
	const sections = h.sections();
	assert.ok(sections.has("memory_guidance"), "the memory guidance section reaches the prompt");
});

it("waits for a person before an approved memory changes or goes", async () => {
	const entry = await t.host.root(async (root) => {
		const things = await root.get(ThingsList, { workspace: PI_WORKSPACE, kind: MemoryKind.name, from: "" });
		const { rows } = await until(things.list, (list) => list.rows.length > 0, root);
		const store = await root.get(MemoryKind.contract, { workspace: PI_WORKSPACE, thing: rows[0]!.thing as never });
		return (await store.add!({ text: "Uses tabs" }, root)).id;
	}, context);
	const code =
		`const patched = await tools.memory__tools__patch(${JSON.stringify({ entry, text: "Uses spaces" })}); ` +
		`const removed = await tools.memory__tools__remove(${JSON.stringify({ entry })}); ` +
		"const { entries, changes } = await tools.memory__tools__list({}); " +
		"return [patched.status, removed.status, entries.map((one) => one.entry.text), changes.length];";
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Asked.")]),
	]);
	assert.equal((await h.ask("Forget the tabs.", context)).status, "done");
	const answer = h.results().at(-1)!.text.replaceAll(/\s/g, "");
	assert.ok(answer.includes('["pending","pending",["Usestabs"],2]'), answer);
	assert.deepEqual((await asks()).map((ask) => ask.input.change).sort(), ["edit", "remove"]);
});

it("withdraws a change that waited since before the mode was auto, and says what still waits", async () => {
	const { entry, change } = await t.host.root(async (root) => {
		const at = async (kind: typeof MemoryKind.name | typeof MemoryToolsKind.name) => {
			const things = await root.get(ThingsList, { workspace: PI_WORKSPACE, kind, from: "" });
			return (await until(things.list, (list) => list.rows.length > 0, root)).rows[0]!.thing as never;
		};
		const store = await root.get(MemoryKind.contract, {
			workspace: PI_WORKSPACE,
			thing: await at(MemoryKind.name),
		});
		const { id } = await store.add!({ text: "Uses tabs" }, root);
		const proposed = await store.propose!({ entry: id }, root);
		const tools = await root.get(MemoryToolsKind.contract, {
			workspace: PI_WORKSPACE,
			thing: await at(MemoryToolsKind.name),
		});
		await tools.configure!({ approval: "auto" }, root);
		return { entry: id, change: proposed.change!.id };
	}, context);
	const code =
		`const { status } = await tools.memory__tools__remove(${JSON.stringify({ entry: change })}); ` +
		"const { entries, changes } = await tools.memory__tools__list({}); " +
		"return [status, entries.map((one) => one.entry.id), changes.length];";
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Withdrawn.")]),
	]);
	assert.equal((await h.ask("Keep the tabs after all.", context)).status, "done");
	const answer = h.results().at(-1)!.text.replaceAll(/\s/g, "");
	assert.ok(answer.includes(`["removed",["${entry}"],0]`), answer);
});
