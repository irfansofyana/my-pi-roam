// The Artifacts plugin on a session's worker: the prompt section that says when a page is worth making reaches the
// agent, and the plugin's page tools are offered beside it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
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

it("sends reports, dashboards and sketches to Pi Roam's own kinds, by the names their tools have", () => {
	for (const tool of [
		"pi__markdown_documents__document__make",
		"pi__html_widgets__widget__make",
		"pi__canvas__board__make",
	]) {
		assert.match(PAGE_GUIDE, new RegExp(`\`${tool}\``));
	}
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

/** Puts the harness's session in a new project, its agents with `role` there (none: as a new session's); the project. */
async function inProject(role?: "viewer" | "participant"): Promise<WorkspaceId> {
	const store = await thingsStore(t.host, context);
	const ann = await person(t, { name: "Ann", in: [store.pi], role: "editor" }, context);
	const by = { kind: "person", person: ann.person } as const;
	const project = await store.makeWorkspace(
		{ kind: Project.name, name: "Site", workspace: store.pi, input: { folder: "/tmp" }, by },
		context,
	);
	await store.moveWorkspace({ workspace: h.workspace, parent: store.pi, to: project }, context);
	const party = { kind: "agent", session: h.session } as const;
	if (role !== undefined)
		await store.setRole({ workspace: project, party, role, extras: [], source: by, by }, context);
	return project;
}

/** Makes a page as the agent, in `workspace` when given; where it lives, and what the agent was answered. */
async function madeIn(workspace?: WorkspaceId): Promise<{ readonly place: WorkspaceId; readonly text: string }> {
	const args = JSON.stringify({ name: "Plan", source: "# Plan", ...(workspace === undefined ? {} : { workspace }) });
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: `return await tools.artifacts__page__make(${args});` })], {
			stopReason: "toolUse",
		}),
		fauxAssistantMessage([fauxText("Made.")]),
	]);
	await h.ask("Make a plan", context);
	const text = resultsText();
	const page = /"page": ?"([^"]+)"/.exec(text)?.[1];
	assert.ok(page !== undefined, text);
	const at = await (await thingsStore(t.host, context)).placeOf(page as ThingId, context);
	return { place: at!.workspace, text };
}

it("makes a page in the session's project when its agents may", async () => {
	const project = await inProject("participant");
	const { place, text } = await madeIn();
	assert.equal(place, project);
	assert.doesNotMatch(text, /"note"/);
});

it("keeps a page in the session, and says so, when its agents may not make one in the project", async () => {
	await inProject();
	const { place, text } = await madeIn();
	assert.equal(place, h.workspace);
	assert.match(text, /"note": ?"Saved in your session/);
});

it("keeps a page in the session for agents that may only read the project", async () => {
	await inProject("viewer");
	const { place, text } = await madeIn();
	assert.equal(place, h.workspace);
	assert.match(text, /"note"/);
});

it("makes a page in the session when told to, or when there is no project, without a note", async () => {
	const alone = await madeIn();
	assert.equal(alone.place, h.workspace);
	assert.doesNotMatch(alone.text, /"note"/);
	await inProject("participant");
	const told = await madeIn(h.workspace);
	assert.equal(told.place, h.workspace);
	assert.doesNotMatch(told.text, /"note"/);
});
