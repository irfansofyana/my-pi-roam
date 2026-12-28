// The Artifacts plugin on a session's worker: the prompt section that says when a page is worth making reaches the
// agent, and the plugin's page tools are offered beside it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { PAGE_GUIDE } from "../worker.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

function resultsText(): string {
	return h
		.results()
		.map((entry) => entry.text)
		.join("\n");
}

it("says when a page is worth making, and how to keep it lean", () => {
	assert.match(PAGE_GUIDE, /15 lines/);
	assert.match(PAGE_GUIDE, /artifacts__page__make/);
	assert.match(PAGE_GUIDE, /SVG/);
	assert.match(PAGE_GUIDE, /expectedVersion/);
});

it("offers the page tools to a session's agent", async () => {
	h.respond([fauxAssistantMessage([fauxText("Ready.")])]);
	await h.ask("What can you do?", context);
	const all = [...h.sections().values()].join("\n");
	assert.match(all, /artifacts__page: /);
});

it("lists the pages the session's agent can read", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'await tools.artifacts__page__make({ name: "Weekly report" }); ' +
						'await tools.artifacts__page__make({ name: "Sprint board" }); ' +
						"const { pages } = await tools.artifacts__page__list({}); " +
						"return { count: pages.length, names: pages.map((row) => row.name).sort() };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Two pages.")]),
	]);
	const result = await h.ask("What pages do I have?", context);
	assert.equal(result.status, "done");
	const text = resultsText();
	assert.match(text, /"count": ?2/);
	assert.match(text, /Sprint board/);
	assert.match(text, /Weekly report/);
});

it("says which outside addresses an HTML page's frame blocks, and takes Markdown as it is", async () => {
	const html = '<!doctype html><script src="https://cdn.example/chart.js"></script><a href="https://ok.example">x</a>';
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						`const web = await tools.artifacts__page__make({ name: "Chart", source: ${JSON.stringify(html)} }); ` +
						'const text = await tools.artifacts__page__make({ name: "Notes", source: "![x](https://a.example/x.png)" }); ' +
						"const read = await tools.artifacts__page__read({ page: text.page }); " +
						"return { web: web.blocked, text: text.blocked ?? null, format: read.format };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Made.")]),
	]);
	await h.ask("Make both", context);
	assert.match(
		resultsText(),
		/"web": ?\["https:\/\/cdn\.example\/chart\.js"\], ?"text": ?null, ?"format": ?"markdown"/,
	);
});
