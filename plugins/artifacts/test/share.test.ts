// A page's share state on the server: publishing gives one stable slug, the pin may be the newest or a revision that
// exists, unpublishing keeps the slug, and publishing again gives the same one back.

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

describe("page share", () => {
	it("publishes once with a stable slug and keeps it across unpublish", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>Week</h1>", format: "html" });
		await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			const empty = await ref.shareState!({}, ctx);
			assert.equal(empty.on, false);
			assert.equal(empty.slug ?? null, null);
			assert.equal(empty.pin ?? null, null);
			const first = await ref.publish!({ pin: "latest" }, ctx);
			assert.match(first.slug, /^[a-z2-7]{12}$/);
			await ref.unpublish!({}, ctx);
			assert.equal((await ref.shareState!({}, ctx)).on, false);
			const again = await ref.publish!({ pin: "latest" }, ctx);
			assert.equal(again.slug, first.slug);
		});
	});

	it("refuses a pin naming a revision the page does not have", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>Week</h1>", format: "html" });
		await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			await assert.rejects(
				ref.publish!({ pin: "7" }, ctx),
				(error: { code?: string; message: string }) => error.code === "invalid" && /revision 7/.test(error.message),
			);
		});
	});

	it("keeps a numeric pin and answers it", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>Week</h1>", format: "html" });
		await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			const { slug } = await ref.publish!({ pin: "1" }, ctx);
			assert.deepEqual(await ref.shareState!({}, ctx), { on: true, slug, pin: "1" });
		});
	});
});
