// A page's share state on the server: publishing gives one stable slug, the pin may be the newest or a revision that
// exists, unpublishing keeps the slug, and publishing again gives the same one back. A link names its page to the Pi's
// owners alone, and only while it is shared.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, isChordError, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, owner } from "@earendil-works/pi-roam/v1/testing";
import { PageKind, REVISIONS_MAX, SharedLink } from "../contract.ts";
import { artifactsPlugin } from "../plugin.ts";
import server from "../server.ts";
import { SharedPageRoute } from "../shared-route.ts";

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

	it("is shared by whoever may change the page, never by a reader", async () => {
		const leo = await k.person("Leo");
		const page = await k.thingIn(k.pi, "Week", { source: "# Week" });
		await k.role(k.pi, k.pi, { kind: "person", person: leo.person }, "viewer");
		const reader = await k.granted(leo, k.pi, page);
		assert.ok(reader.includes("shareState"));
		assert.ok(!reader.includes("publish") && !reader.includes("unpublish"), reader.join(" "));
		await k.role(k.pi, page, { kind: "person", person: leo.person }, "participant");
		assert.ok((await k.granted(leo, k.pi, page)).includes("publish"));
	});

	it("keeps the revision its link is pinned to, however many saves follow", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>0</h1>", format: "html" });
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			await ref.writeSource!({ source: "<h1>1</h1>" }, ctx);
			await ref.publish!({ pin: "2" }, ctx);
			for (let n = 2; n < REVISIONS_MAX * 2; n += 1) await ref.writeSource!({ source: `<h1>${n}</h1>` }, ctx);
			assert.equal((await ref.revisions!({}, ctx)).length, REVISIONS_MAX);
			assert.equal((await ref.readSource!({ version: 2 }, ctx)).source, "<h1>1</h1>");
		});
	});
});

describe("a shared page's link", () => {
	/** What `slug` names to `principal`: the page and its pin, null while it isn't shared, or that they are refused. */
	const named = (slug: string, principal: PiRoamPrincipal) =>
		k.host.root(
			async (ctx) => {
				try {
					return (await ctx.get(SharedLink, { slug })).shared.value;
				} catch (error) {
					if (isChordError(error, "forbidden")) return "refused";
					throw error;
				}
			},
			context,
			{ principal },
		);

	it("names its page to an owner while it is shared, and to nobody else", async () => {
		const ann = await k.person("Ann");
		const boss = await owner(k, context);
		const page = await k.thingIn(k.pi, "Week", { source: "# Week" });
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			const { slug } = await ref.publish!({}, ctx);
			assert.deepEqual(await named(slug, boss), { page, pin: "latest" });
			// An Editor who shared it reads the page in the app, not through the link.
			assert.equal(await named(slug, ann), "refused");
			await ref.unpublish!({}, ctx);
			assert.equal(await named(slug, boss), null);
			assert.equal(await named("aaaaaaaaaaaa", boss), null, "an unknown link reads like one no longer shared");
			await ref.publish!({ pin: "1" }, ctx);
			assert.deepEqual(await named(slug, boss), { page, pin: "1" });
		});
	});

	it("carries one slug and nothing below it", () => {
		assert.deepEqual(SharedPageRoute.parse(["abcdefgh2345"]), { value: "abcdefgh2345", inner: [] });
		assert.deepEqual(SharedPageRoute.parse([]), { value: undefined, inner: [] });
		for (const wrong of [["a", "b"], ["ABCDEFGH2345"], ["abcdefgh2345", "x"]])
			assert.equal(SharedPageRoute.parse(wrong), undefined);
	});
});
