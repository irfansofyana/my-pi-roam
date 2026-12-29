// Live-ish lifecycle smoke: a real local Git repository and project, a started card, and the server engine creates
// the card's worktree and session. This runs on the test server (no real model turn), so it verifies the durable
// start path without waiting for an agent answer, then the card's changes and its landing.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	ArchivedList,
	BACKGROUND_CONTEXT as context,
	idOf,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { AgentKind, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import {
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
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
	await writeFile(join(repo, "README.md"), "smoke\n", "utf8");
	execFileSync("git", ["add", "README.md"], { cwd: repo });
	execFileSync("git", ["commit", "-q", "-m", "first"], { cwd: repo });
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
});

after(async () => {
	try {
		await t?.close(context);
	} finally {
		await rm(repo, { recursive: true, force: true });
	}
});

it("starts a card in a worktree and session of its own, shows its changes and lands them", async () => {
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

	// What the page's Show changes and Land ask of the server, on the machine: neither ran while each looked its
	// registries up inside the method.
	const worktree = current.worktree;
	await writeFile(join(worktree, "limiter.txt"), "sixty a minute\n", "utf8");
	await assert.rejects(ref.land!({ card: card.id }, context), /uncommitted/);
	execFileSync("git", ["add", "limiter.txt"], { cwd: worktree });
	execFileSync("git", ["commit", "-q", "-m", "limit"], { cwd: worktree });
	const changes = await ref.changes!({ card: card.id }, context);
	assert.deepEqual(
		changes.files.map((file) => file.path),
		["limiter.txt"],
	);
	assert.match(changes.patch, /\+sixty a minute/);
	// The card's own agent: refused until a person lets agents land, then it lands what was offered for review.
	const agent = await t.client({ kind: "worker", session: current.session }, context);
	const asAgent = await agent.get(BoardKind.contract, { workspace: current.session as never, thing: board }, context);
	await assert.rejects(asAgent.land!({ card: card.id }, context), /agents may not land work/);
	await ref.configure!({ agentsLand: true }, context);
	await assert.rejects(asAgent.land!({ card: card.id }, context), /only a card in Review/);
	await ref.move!({ card: card.id, status: "review" }, context);
	const landed = await asAgent.land!({ card: card.id }, context);
	assert.equal(landed.status, "done");
	assert.equal(landed.worktree, "");
	assert.equal(await readFile(join(repo, "limiter.txt"), "utf8"), "sixty a minute\n");
});

// A session takes its assignment only once its worker runs, and Pi Roam starts workers with flags of its own Node.
const NO_WORKERS =
	Number(process.versions.node.split(".")[0]) < 26 ? "agent workers need Node 26, as Pi Roam installs it" : false;

it(
	"tells a card's agent of a comment, and archives a stopped card's session once a new one has its work",
	{ skip: NO_WORKERS },
	async () => {
		const store = await thingsStore(t.host, context);
		const ann = await person(t, { name: "Bea", in: [store.pi], role: "editor" }, context);
		const client = await t.client(ann, context);
		const by = { kind: "person", person: ann.person } as const;
		const project = await store.makeWorkspace(
			{ kind: Project.name, name: "Restarts", workspace: store.pi, input: { folder: repo }, by },
			context,
		);
		const board = await store.make(
			{ kind: BoardKind.name, name: "Board", workspace: project, input: {}, by },
			context,
		);
		const ref = await client.get(BoardKind.contract, { workspace: project, thing: board }, context);
		const { id } = await ref.create!({ title: "Restarted" }, context);
		/** The card once its start job is through, its session one of `not`'s none. */
		const running = async (not?: string): Promise<Card> => {
			let found: Card | undefined;
			await until(
				ref.cards!,
				(cards) => {
					found = cards.find((card) => card.id === id);
					return found !== undefined && found.session !== null && found.session !== not && found.job === null;
				},
				context,
			);
			return found!;
		};
		/** The sessions in the project's archive, once `count` are there. */
		const archived = async (screen: string, count: number): Promise<readonly string[]> => {
			const list = await client.get(ArchivedList, { workspace: project, screen }, context);
			try {
				return (await until(list.list, ({ rows }) => rows.length >= count, context)).rows.map(
					(row) => row.workspace,
				);
			} finally {
				list.release();
			}
		};
		await ref.start!({ card: id }, context);
		const first = (await running()).session!;

		// A person's comment reaches the agent, which answers it: the send was refused, unseen, while it was the person's.
		const provider = await testModelProvider(t, { workspace: project, by: ann, script: ["Heard you."] }, context);
		await t.host.root(async (root) => {
			const workspace = first as never;
			const list = await root.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
			const own = (await until(list.list, () => true, root)).rows.filter((row) => row.from === null).at(-1);
			const agent = await root.get(AgentKind.contract, { workspace, thing: idOf(AgentKind, own as never)! });
			const conversation = await until(agent.main, (key) => key !== null, root);
			await withTicks(agent, "configure")!.setModel(
				{ conversation: conversation!, model: { provider, model: "faux-1" as never, thinking: "off" } },
				root,
			);
		}, context);
		await ref.comment!({ card: id, text: "Please look again" }, context);
		const answered = () =>
			t.host.root(async (root) => {
				const control = await root.get(SessionControl, { session: first });
				try {
					return (await control.answer({ entries: 20 }, root)).answers;
				} finally {
					control.release();
				}
			}, context);
		let answers = await answered();
		for (let tries = 0; answers.length === 0 && tries < 100; tries += 1) {
			await new Promise((done) => setTimeout(done, 100));
			answers = await answered();
		}
		assert.equal(answers[0]?.text, "Heard you.");
		assert.equal(answers[0]?.author?.kind, "person");

		const stopped = await ref.stop!({ card: id }, context);
		assert.deepEqual(stopped.oldSessions, [first]);
		assert.deepEqual(await archived("stopped", 0), [], "a stopped card's session stays readable until it restarts");
		await ref.start!({ card: id }, context);
		const again = await running(first);
		assert.deepEqual(again.oldSessions, []);
		assert.deepEqual(await archived("restarted", 1), [first], "the old session alone, not the new one");
	},
);
