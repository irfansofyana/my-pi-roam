// The page kind on the server: its source starts from the make's input, each save writes a revision, a stale save is
// refused with the current version named, a source over the cap is refused, and 20 revisions stay.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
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

	it("keeps 20 revisions: the first, the newest, and steps between", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>0</h1>", format: "html" });
		await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			for (let n = 1; n <= REVISIONS_MAX + 5; n += 1) await ref.writeSource!({ source: `<h1>${n}</h1>` }, ctx);
			const versions = (await ref.revisions!({}, ctx)).map((row) => row.version);
			assert.equal(versions.length, REVISIONS_MAX);
			assert.deepEqual(versions.slice(0, 5), [26, 25, 24, 23, 22]);
			assert.equal(versions.at(-1), 1);
			assert.equal((await ref.readSource!({ version: 1 }, ctx)).source, "<h1>0</h1>");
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

	it("keeps every one of many edits made at once, no version twice", async () => {
		const ann = await k.person("Ann");
		const words = ["a", "b", "c", "d", "e", "f"];
		for (const format of ["markdown", "html"] as const) {
			const page = await k.thingIn(k.pi, "Plan", { source: words.map((w) => `<${w}>`).join("\n"), format });
			await k.holding(ann, k.pi, page, async (ref, ctx) => {
				await Promise.all(words.map((w) => ref.edit!({ edits: [{ old: `<${w}>`, new: `${w} done` }] }, ctx)));
				const now = await ref.readSource!({}, ctx);
				assert.equal(now.source, words.map((w) => `${w} done`).join("\n"));
				const sources = new Set<string>();
				for (const { version } of await ref.revisions!({}, ctx))
					sources.add((await ref.readSource!({ version }, ctx)).source);
				assert.equal(sources.size, now.version);
			});
		}
	});

	it("keeps a version once the person is gone without a word, as theirs", async () => {
		const ann = await k.person("Ann");
		const bob = await k.person("Bob");
		const page = await k.thingIn(k.pi, "Plan", { source: "- [ ] one" });
		for (const one of [ann, bob]) await k.role(k.pi, page, { kind: "person", person: one.person }, "participant");
		await k.holding(bob, k.pi, page, async (watching, watchingCtx) => {
			await k.holding(ann, k.pi, page, async (ref, ctx) => {
				await ref.tick!({ line: 0, text: "- [ ] one", done: true }, ctx);
			});
			let rows = await watching.revisions!({}, watchingCtx);
			for (let tries = 0; tries < 50 && rows.length < 2; tries += 1) {
				await wait(20);
				rows = await watching.revisions!({}, watchingCtx);
			}
			assert.equal(rows[0]?.version, 2);
			assert.match(rows[0]!.author, new RegExp(ann.person));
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
