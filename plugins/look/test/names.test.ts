// The names the look relies on: Pi Roam's tokens, the `data-*` names of its page and of this suite's plugins, and one name
// of the title row. A rule on a name that is gone does nothing, and without an error, so this says which ones are gone.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const LOOK = fileURLToPath(new URL("../", import.meta.url));
const PLUGINS = join(LOOK, "..");
const PACKAGES = join(PLUGINS, "../node_modules/@earendil-works");

const read = (folder: string, files: string) =>
	globSync(files, { cwd: folder })
		.map((file) => readFileSync(join(folder, file), "utf8"))
		.join("\n");
const names = (text: string, name: RegExp) => new Set([...text.matchAll(name)].map(([, found]) => found ?? ""));
const withoutComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");

const css = withoutComments(read(LOOK, "*.css"));
const code = withoutComments(read(LOOK, "*.tsx"));
/** The suite's other plugins: the look names parts of theirs too. */
const ours = read(PLUGINS, "{kanban,learned-skills,litellm,memory,threads,todos}/*.{ts,tsx}");
const theirs = {
	styles: [
		read(PACKAGES, "pi-roam/{src,plugins}/**/*.css"),
		read(PACKAGES, "{design-tokens,elanor-react}/dist/**/*.css"),
	].join("\n"),
	code: [
		read(PACKAGES, "pi-roam/{src,plugins}/**/*.{ts,tsx,css}"),
		read(PACKAGES, "elanor-react/dist/**/*.{js,css}"),
		read(join(PACKAGES, "../@base-ui/react"), "esm/**/*DataAttributes.js"),
	].join("\n"),
};

describe("the names in the look", () => {
	it("are tokens that Pi Roam has", () => {
		const known = names(theirs.styles, /(--[a-z][a-z0-9-]*)\s*:/g);
		const set = names(theirs.code, /["'`](--[a-z][a-z0-9-]*)/g);
		const used = names(css, /(--[a-z][a-z0-9-]*)/g);
		assert.ok(used.size > 40, "the look uses tokens");
		assert.deepEqual(
			[...used].filter((name) => !name.startsWith("--look-") && !known.has(name) && !set.has(name)),
			[],
		);
	});

	it("are `data-*` names that Pi Roam or a plugin of this suite has", () => {
		const known = names(`${theirs.code}\n${ours}`, /\b(data-[a-z][a-z0-9-]*)/g);
		const used = names(`${css}\n${code}`, /\[(data-[a-z][a-z0-9-]*)/g);
		assert.ok(used.size > 40, "the look uses `data-*` names");
		assert.deepEqual(
			[...used].filter((name) => !name.startsWith("data-look-") && !known.has(name)),
			[],
		);
	});

	it("are the key that queues a message, and the popover that gets the cost", () => {
		assert.match(read(PACKAGES, "pi-roam/plugins/transcript/composer-keys.ts"), /transcriptPlugin\.id\("queue"\)/);
		assert.match(read(PACKAGES, "pi-roam/plugins/transcript/figures.tsx"), /data-figure-detail=\{kind\}/);
	});

	it("are the title row that `one-row.tsx` gives to the panes", () => {
		assert.match(code, /namedContext<TitleRow \| null>\("pi\.chrome\.title-row"/);
		assert.match(
			read(PACKAGES, "pi-roam/plugins/chrome/title-row.ts"),
			/namedContext<TitleRow \| null>\(chromePlugin\.id\("title-row"\)/,
		);
	});
});
