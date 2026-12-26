// The list kind on the server: setTodos validates (non-blank text, one in_progress, a note on blocked), trims, guards
// expectedRevision, clears on an empty list, and a viewer reads without writing.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, ROOT_CONVERSATION, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { TodoListKind } from "../contract.ts";
import { todosPlugin } from "../plugin.ts";
import server from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof TodoListKind>;
beforeEach(async () => {
	k = await kindServer({ name: todosPlugin.name, root: ROOT, server }, TodoListKind, context);
});
afterEach(async () => {
	await k.close();
});

describe("todos list kind", () => {
	it("writes one conversation's trimmed list, keeps notes and bumps revisions", async () => {
		const ann = await k.person("Ann");
		const thing = await k.thingIn(k.pi, "Todos", {});
		await k.role(k.pi, thing, { kind: "person", person: ann.person }, "editor");
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			const record = await ref.setTodos!(
				{
					conversation: ROOT_CONVERSATION,
					steps: [
						{ text: "  Read the code  ", status: "in_progress", note: "  going  " },
						{ text: "Run the tests", status: "pending" },
					],
				},
				ctx,
			);
			assert.equal(record.revision, 1);
			assert.deepEqual(record.steps, [
				{ text: "Read the code", status: "in_progress", note: "going" },
				{ text: "Run the tests", status: "pending" },
			]);
			await until(
				ref.lists!,
				(lists) => lists.length === 1 && lists[0]?.steps.length === 2,
				within("the lists", ctx),
			);
			const next = await ref.setTodos!(
				{
					conversation: ROOT_CONVERSATION,
					steps: [{ text: "Read the code", status: "completed" }],
					expectedRevision: 1,
				},
				ctx,
			);
			assert.equal(next.revision, 2);
		});
	});

	it("refuses two in_progress, a blocked step without a note, blank text and a stale expectedRevision", async () => {
		const ann = await k.person("Ann");
		const thing = await k.thingIn(k.pi, "Todos", {});
		await k.role(k.pi, thing, { kind: "person", person: ann.person }, "editor");
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			await refused(
				ref.setTodos!(
					{
						conversation: ROOT_CONVERSATION,
						steps: [
							{ text: "A", status: "in_progress" },
							{ text: "B", status: "in_progress" },
						],
					},
					ctx,
				),
				"invalid",
			);
			await refused(
				ref.setTodos!({ conversation: ROOT_CONVERSATION, steps: [{ text: "A", status: "blocked" }] }, ctx),
				"invalid",
			);
			await refused(
				ref.setTodos!({ conversation: ROOT_CONVERSATION, steps: [{ text: "   ", status: "pending" }] }, ctx),
				"invalid",
			);
			await ref.setTodos!({ conversation: ROOT_CONVERSATION, steps: [{ text: "A", status: "pending" }] }, ctx);
			await refused(
				ref.setTodos!(
					{ conversation: ROOT_CONVERSATION, steps: [{ text: "B", status: "pending" }], expectedRevision: 0 },
					ctx,
				),
				"invalid",
			);
			await ref.setTodos!(
				{ conversation: ROOT_CONVERSATION, steps: [{ text: "B", status: "pending" }], expectedRevision: 1 },
				ctx,
			);
		});
	});

	it("clears a conversation's list with an empty list, and lets a viewer read without writing", async () => {
		const ann = await k.person("Ann");
		const bob = await k.person("Bob");
		const thing = await k.thingIn(k.pi, "Todos", {});
		await k.role(k.pi, thing, { kind: "person", person: ann.person }, "editor");
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			await ref.setTodos!({ conversation: ROOT_CONVERSATION, steps: [{ text: "A", status: "pending" }] }, ctx);
			await until(ref.lists!, (lists) => lists.length === 1, within("the lists", ctx));
			const cleared = await ref.setTodos!({ conversation: ROOT_CONVERSATION, steps: [] }, ctx);
			assert.equal(cleared.steps.length, 0);
			await until(ref.lists!, (lists) => lists.length === 0, within("the lists", ctx));
		});
		await k.role(k.pi, thing, { kind: "person", person: bob.person }, "viewer");
		await k.holding(bob, k.pi, thing, async (ref) => {
			assert.ok(ref.lists !== undefined);
			assert.equal(ref.setTodos, undefined);
		});
	});
});
