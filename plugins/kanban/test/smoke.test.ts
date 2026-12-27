// Live-ish lifecycle smoke: a real local Git repository and project, a started card, and the server engine creates
// the card's worktree and session. This runs on the test server (no real model turn), so it verifies the durable
// start path without waiting for an agent answer.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { person, type TestServer, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { BoardKind, type Card } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const POLL = 150;

let t: TestServer;
let repo: string;

before(async () => {
	process.env.KANBAN_POLL_MS = String(POLL);
	repo = await mkdtemp(join(tmpdir(), "kanban-smoke-"));
	execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo });
	execFileSync("git", ["config", "user.email", "smoke@example.com"], { cwd: repo });
	execFileSync("git", ["config", "user.name", "Smoke"], { cwd: repo });
	await import("node:fs/promises").then(({ writeFile }) => writeFile(join(repo, "README.md"), "smoke\n", "utf8"));
	execFileSync("git", ["add", "README.md"], { cwd: repo });
	execFileSync("git", ["commit", "-q", "-m", "first"], { cwd: repo });
	t = await testServer({ plugins: [ROOT] }, context);
});

after(async () => {
	try {
		await t?.close(context);
	} finally {
		await rm(repo, { recursive: true, force: true });
	}
});

it("starts a card: creates the worktree and the card session", async () => {
	const store = await thingsStore(t.host, context);
	const ann = await person(t, { name: "Ann", in: [store.pi], role: "editor" }, context);
	const client = await t.client(ann, context);
	const by = { kind: "person", person: ann.person } as const;
	const project = await store.makeWorkspace(
		{ kind: Project.name, name: "Smoke project", workspace: store.pi, input: { folder: repo }, by },
		context,
	);
	const board = await store.make(
		{ kind: BoardKind.name, name: "Smoke board", workspace: project, input: {}, by },
		context,
	);
	const ref = await client.get(BoardKind.contract, { workspace: project, thing: board }, context);
	const card = await ref.create!({ title: "Smoke card", description: "Check the start path" }, context);
	const started = await ref.start!({ card: card.id }, context);
	assert.equal(started.job?.kind, "start");

	let current: Card | undefined;
	await until(
		ref.cards!,
		(cards) => {
			current = cards.find((each) => each.id === card.id);
			return current !== undefined && current.session !== null && current.worktree !== "";
		},
		context,
	);
	assert.ok(current !== undefined);
	assert.ok(current.session !== null);
	const info = await stat(current.worktree);
	assert.equal(info.isDirectory(), true);
	assert.match(current.branch, /^card\//);
});
