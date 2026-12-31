// What a page named in a message tells the agents.

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { kindServer } from "@earendil-works/pi-roam/v1/testing";
import { PageKind } from "../contract.ts";
import { artifactsPlugin } from "../plugin.ts";
import server from "../server.ts";
import { expandPage } from "../worker.ts";

it("brings its source with a page named in a message, to whoever may read it", async () => {
	const root = fileURLToPath(new URL("../", import.meta.url));
	const k = await kindServer({ name: artifactsPlugin.name, root, server }, PageKind, context);
	try {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Mine", { source: "# Launch" });
		const budget = { bytes: 1000, lines: 10, images: 1 };
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			assert.deepEqual(await expandPage(ref, budget, ctx), {
				kind: "expanded",
				content: [{ type: "text", text: "markdown, version 1:\n# Launch" }],
			});
			assert.deepEqual(await expandPage({} as typeof ref, budget, ctx), { kind: "unavailable" });
		});
	} finally {
		await k.close();
	}
});
