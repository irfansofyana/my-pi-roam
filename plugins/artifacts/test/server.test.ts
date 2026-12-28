// The page kind on the server: its source starts from the make's input, each save writes a revision, a stale save is
// refused with the current version named, a source over the cap is refused, and only the newest 20 revisions stay.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { PageKind, REVISIONS_MAX, SOURCE_BYTES_MAX } from "../contract.ts";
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

describe("page stats", () => {
	it("answers its newest version, who saved it and when, and its share state", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>Week</h1>", format: "html" });
		await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			const first = await ref.stats!({}, ctx);
			assert.equal(first.versions, 1);
			assert.equal(typeof first.savedAt, "number");
			assert.equal(first.share.on, false);
			await ref.writeSource!({ source: "<h1>Two</h1>" }, ctx);
			const { slug } = await ref.publish!({}, ctx);
			const next = await ref.stats!({}, ctx);
			assert.equal(next.versions, 2);
			assert.deepEqual(next.share, { on: true, slug, pin: "latest" });
		});
	});
});

describe("page source", () => {
	it("starts from the make's source and writes a revision per save", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>Week</h1>", format: "html" });
		await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			assert.deepEqual(await ref.readSource!({}, ctx), { source: "<h1>Week</h1>", version: 1, format: "html" });
			const saved = await ref.writeSource!({ source: "<h1>Week 2</h1>", expectedVersion: 1 }, ctx);
			assert.equal(saved.version, 2);
			const list = await ref.revisions!({}, ctx);
			assert.deepEqual(
				list.map((revision) => revision.version),
				[2, 1],
			);
		});
	});

	it("refuses a write against a moved version and keeps the page as it was", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>Week</h1>", format: "html" });
		await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			await ref.writeSource!({ source: "<h1>Two</h1>", expectedVersion: 1 }, ctx);
			await assert.rejects(
				ref.writeSource!({ source: "<h1>Stale</h1>", expectedVersion: 1 }, ctx),
				(error: { code?: string; message: string }) => error.code === "invalid" && /version 2/.test(error.message),
			);
			assert.deepEqual(await ref.readSource!({}, ctx), { source: "<h1>Two</h1>", version: 2, format: "html" });
		});
	});

	it("refuses a source over the cap and keeps the page as it was", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>Week</h1>", format: "html" });
		await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			await assert.rejects(
				ref.writeSource!({ source: "x".repeat(SOURCE_BYTES_MAX + 1) }, ctx),
				(error: { code?: string; message: string }) =>
					error.code === "invalid" && /at most 4 MiB/.test(error.message),
			);
			assert.equal((await ref.readSource!({}, ctx)).version, 1);
		});
	});

	it("keeps the newest revisions only", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>0</h1>", format: "html" });
		await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			for (let n = 1; n <= REVISIONS_MAX; n += 1) await ref.writeSource!({ source: `<h1>${n}</h1>` }, ctx);
			const list = await ref.revisions!({}, ctx);
			assert.equal(list.length, REVISIONS_MAX);
			assert.equal(list[0]?.version, REVISIONS_MAX + 1);
			assert.equal(list.at(-1)?.version, 2);
		});
	});
});

describe("a Markdown page", () => {
	it("is what a make without a format gives, unless its source is a whole HTML document", async () => {
		const ann = await k.person("Ann");
		const formats = { "# Week": "markdown", "a < b": "markdown", "\n<!doctype html><p>x": "html" } as const;
		for (const [source, format] of Object.entries(formats)) {
			const page = await k.thingIn(k.pi, "Week", { source });
			await k.holding(ann, k.pi, page, async (ref, ctx) => {
				assert.deepEqual(await ref.readSource!({}, ctx), { source, version: 1, format });
			});
		}
	});

	it("merges a save made from an older version with what was written since", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Plan", { source: "# Plan\n\none\n\ntwo\n" });
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			await ref.edit!({ edits: [{ old: "one", new: "one, by hand" }] }, ctx);
			await ref.writeSource!({ source: "# Plan\n\none\n\ntwo, by the agent\n", expectedVersion: 1 }, ctx);
			const now = await ref.readSource!({}, ctx);
			assert.equal(now.source, "# Plan\n\none, by hand\n\ntwo, by the agent\n");
			assert.equal(now.version, 3);
		});
	});

	it("ticks a task without a version of its own, and refuses one that is gone", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Plan", { source: "- [ ] one\n- [ ] two" });
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			await ref.tick!({ line: 0, text: "- [ ] one", done: true }, ctx);
			await ref.tick!({ line: 1, text: "- [ ] two", done: true }, ctx);
			await assert.rejects(ref.tick!({ line: 0, text: "- [ ] three", done: true }, ctx), /no such task/);
			assert.deepEqual(await ref.keep!({}, ctx), { version: 2 });
			assert.equal((await ref.readSource!({}, ctx)).source, "- [x] one\n- [x] two");
		});
	});

	it("restores an older version as a new one, and keeps nothing twice", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Plan", { source: "first" });
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			await ref.writeSource!({ source: "second" }, ctx);
			assert.deepEqual(await ref.restore!({ version: 1 }, ctx), { version: 3 });
			assert.deepEqual(await ref.keep!({}, ctx), { version: 3 });
			assert.equal((await ref.readSource!({}, ctx)).source, "first");
			assert.equal((await ref.readSource!({ version: 2 }, ctx)).source, "second");
		});
	});
});

describe("edits of an HTML page", () => {
	it("apply all or none, each old text occurring once", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<p>a</p><p>b</p>", format: "html" });
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			const edits = [
				{ old: "a", new: "A" },
				{ old: "<p>", new: "<b>" },
			];
			await assert.rejects(ref.edit!({ edits }, ctx), /edit 2's old text occurs more than once/);
			assert.equal((await ref.readSource!({}, ctx)).source, "<p>a</p><p>b</p>");
			assert.deepEqual(await ref.edit!({ edits: [{ old: "b<", new: "$&<" }] }, ctx), { version: 2 });
			assert.equal((await ref.readSource!({}, ctx)).source, "<p>a</p><p>$&</p>");
		});
	});
});
