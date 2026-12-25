// The diagram kind on the server: its live code starts from the make's input, is read, written and edited by a
// writer, and a viewer reads it without writing it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { DiagramKind } from "../contract.ts";
import { mermaidStudioPlugin } from "../plugin.ts";
import server from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof DiagramKind>;
beforeEach(async () => {
	k = await kindServer({ name: mermaidStudioPlugin.name, root: ROOT, server }, DiagramKind, context);
});
afterEach(async () => {
	await k.close();
});

describe("diagram text", () => {
	it("starts from the make's code and is read, written and edited by a writer", async () => {
		const ann = await k.person("Ann");
		const diagram = await k.thingIn(k.pi, "Flow", { code: "flowchart LR\n  A --> B" });
		await k.holding(ann, k.pi, diagram, async (ref, ctx) => {
			assert.deepEqual(await ref.readText!({}, ctx), { code: "flowchart LR\n  A --> B" });
			await ref.writeText!({ code: "flowchart LR\n  A --> B --> C" }, ctx);
			assert.deepEqual(await ref.readText!({}, ctx), { code: "flowchart LR\n  A --> B --> C" });
			await ref.edit!({ edits: [{ old: "A --> B", new: "A --> X" }] }, ctx);
			assert.deepEqual(await ref.readText!({}, ctx), { code: "flowchart LR\n  A --> X --> C" });
		});
	});

	it("lets a viewer read it but not write it", async () => {
		const ann = await k.person("Ann");
		const bob = await k.person("Bob");
		const diagram = await k.thingIn(k.pi, "Flow", { code: 'pie\n  "Dogs" : 386' });
		await k.role(k.pi, diagram, { kind: "person", person: bob.person }, "viewer");
		await k.holding(bob, k.pi, diagram, async (ref, ctx) => {
			assert.deepEqual(await ref.readText!({}, ctx), { code: 'pie\n  "Dogs" : 386' });
			assert.equal(ref.writeText, undefined);
			assert.equal(ref.edit, undefined);
		});
		assert.ok(ann);
	});
});
