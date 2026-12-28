// A page's restore on the server: an earlier revision becomes current again, written as a new revision, and a number
// the page does not have is refused.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { PageKind } from "../contract.ts";
import { artifactsPlugin } from "../plugin.ts";
import server from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof PageKind>;
beforeEach(async () => {
	k = await kindServer({ name: artifactsPlugin.name, root: ROOT, server }, PageKind, context);
});
afterEach(async () => {
	await k.close();
});

describe("page restore", () => {
	it("makes an earlier revision current as a new one and keeps the history", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>One</h1>", format: "html" });
		await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			await ref.writeSource!({ source: "<h1>Two</h1>", expectedVersion: 1 }, ctx);
			const back = await ref.restore!({ version: 1 }, ctx);
			assert.equal(back.version, 3);
			assert.deepEqual(await ref.readSource!({}, ctx), { source: "<h1>One</h1>", version: 3, format: "html" });
			assert.deepEqual(
				(await ref.revisions!({}, ctx)).map((revision) => revision.version),
				[3, 2, 1],
			);
		});
	});

	it("refuses a revision the page does not have", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>One</h1>", format: "html" });
		await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			await assert.rejects(
				ref.restore!({ version: 9 }, ctx),
				(error: { code?: string; message: string }) => error.code === "invalid" && /9/.test(error.message),
			);
		});
	});
});
