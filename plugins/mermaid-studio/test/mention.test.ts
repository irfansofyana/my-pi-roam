// What a diagram named in a message tells the agents.

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { kindServer } from "@earendil-works/pi-roam/v1/testing";
import { DiagramKind } from "../contract.ts";
import { mermaidStudioPlugin } from "../plugin.ts";
import server from "../server.ts";
import { expandDiagram } from "../worker.ts";

it("brings its code with a diagram named in a message, to whoever may read it", async () => {
	const root = fileURLToPath(new URL("../", import.meta.url));
	const k = await kindServer({ name: mermaidStudioPlugin.name, root, server }, DiagramKind, context);
	try {
		const ann = await k.person("Ann");
		const diagram = await k.thingIn(k.pi, "Mine", { code: "flowchart LR\n  A --> B" });
		const budget = { bytes: 1000, lines: 10, images: 1 };
		await k.holding(ann, k.pi, diagram, async (ref, ctx) => {
			assert.deepEqual(await expandDiagram(ref, budget, ctx), {
				kind: "expanded",
				content: [{ type: "text", text: "flowchart LR\n  A --> B" }],
			});
			assert.deepEqual(await expandDiagram({} as typeof ref, budget, ctx), { kind: "unavailable" });
		});
	} finally {
		await k.close();
	}
});
