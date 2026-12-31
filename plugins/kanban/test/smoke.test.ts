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
	type JsonValue,
	Request,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { RequestOutcomeOf } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import {
	agentAsks,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { type BoardId, BoardKind, type Card, Review } from "../contract.ts";
import { changeCard, KanbanStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const POLL = 150;

let t: TestServer;
let repo: string;

before(async () => {
	process.env.KANBAN_POLL_MS = String(POLL);
	process.env.KANBAN_REST_MS = "500";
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
	// How this one lands is a person's to choose: a pull request here, which needs the remote this repository lacks.
	await assert.rejects(asAgent.land!({ card: card.id, publish: "pr" }, context), /only a person chooses/);
	await assert.rejects(ref.land!({ card: card.id, publish: "pr" }, context), /origin/);
	const landed = await asAgent.land!({ card: card.id }, context);
	assert.equal(landed.status, "done");
	assert.equal(landed.worktree, "");
	assert.equal(await readFile(join(repo, "limiter.txt"), "utf8"), "sixty a minute\n");
});

/** A board of its own, in a project on the repository, as a person of its own sees it. */
async function boardOf(name: string) {
	const store = await thingsStore(t.host, context);
	const who = await person(t, { name, in: [store.pi], role: "editor" }, context);
	const client = await t.client(who, context);
	const by = { kind: "person", person: who.person } as const;
	const project = await store.makeWorkspace(
		{ kind: Project.name, name, workspace: store.pi, input: { folder: repo }, by },
		context,
	);
	const board = await store.make({ kind: BoardKind.name, name, workspace: project, input: {}, by }, context);
	const ref = await client.get(BoardKind.contract, { workspace: project, thing: board }, context);
	/** Card `id` once it is as `ready` says. */
	const once = async (id: string, ready: (card: Card) => boolean): Promise<Card> => {
		const cards = await until(ref.cards!, (all) => all.some((card) => card.id === id && ready(card)), context);
		return cards.find((card) => card.id === id)!;
	};
	return { ref, once, client, board: board as BoardId };
}

it("starts a card from a feature branch, and lands it there and not on the board's base", async () => {
	const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
	git("branch", "feat/api");
	const { ref, once } = await boardOf("Stacked");
	const main = git("rev-parse", "main");
	const { id } = await ref.create!({ title: "On top", base: "feat/api" }, context);
	assert.ok((await ref.branches!({}, context)).includes("feat/api"));
	await ref.start!({ card: id }, context);
	const card = await once(id, (each) => each.problem !== null || each.session !== null);
	assert.deepEqual([card.problem, card.baseCommit], [null, git("rev-parse", "feat/api")]);
	await writeFile(join(card.worktree, "stacked.txt"), "on top\n", "utf8");
	execFileSync("git", ["add", "."], { cwd: card.worktree });
	execFileSync("git", ["commit", "-q", "-m", "on top"], { cwd: card.worktree });
	await once(id, (each) => each.job === null || each.job.step === "assigning");
	// Its own branch is among those offered: landed there, the work would go when the branch is cleared.
	await ref.stop!({ card: id }, context);
	await assert.rejects(ref.edit!({ card: id, base: card.branch }, context), /own branch/);
	const landed = await ref.land!({ card: id }, context);
	assert.equal(landed.status, "done");
	assert.equal(git("show", "feat/api:stacked.txt"), "on top");
	assert.equal(git("rev-parse", "main"), main, "the board's base did not move");
});

it("takes a started card to a branch only origin has: shows its changes against it, and lands it there", async () => {
	const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
	const origin = await mkdtemp(join(tmpdir(), "kanban-origin-"));
	try {
		execFileSync("git", ["init", "-q", "--bare", origin]);
		git("remote", "add", "origin", origin);
		git("branch", "feat/away");
		git("push", "-q", "origin", "feat/away");
		git("branch", "-D", "feat/away");
		// Not even seen here, as one a teammate just pushed.
		git("update-ref", "-d", "refs/remotes/origin/feat/away");
		const { ref, once } = await boardOf("Retargeted");
		const { id } = await ref.create!({ title: "Moves on" }, context);
		await ref.start!({ card: id }, context);
		const card = await once(id, (each) => each.problem !== null || each.session !== null);
		assert.equal(card.problem, null);
		await writeFile(join(card.worktree, "moved.txt"), "moved\n", "utf8");
		execFileSync("git", ["add", "."], { cwd: card.worktree });
		execFileSync("git", ["commit", "-q", "-m", "moved"], { cwd: card.worktree });
		await once(id, (each) => each.job === null || each.job.step === "assigning");
		await ref.stop!({ card: id }, context);
		await ref.edit!({ card: id, base: "feat/away" }, context);
		const { base, files } = await ref.changes!({ card: id }, context);
		assert.equal(base, "feat/away");
		assert.deepEqual(
			files.map(({ path }) => path),
			["moved.txt"],
		);
		assert.equal(git("branch", "--list", "feat/away"), "", "looking makes no branch");
		const landed = await ref.land!({ card: id }, context);
		assert.equal(landed.status, "done");
		assert.equal(git("show", "feat/away:moved.txt"), "moved");
	} finally {
		git("remote", "remove", "origin");
		await rm(origin, { recursive: true, force: true });
	}
});

it("says so on the card when the branch to start from is nowhere", async () => {
	const { ref, once } = await boardOf("Nowhere");
	const { id } = await ref.create!({ title: "Lost", base: "feat/nowhere" }, context);
	await ref.start!({ card: id }, context);
	assert.match((await once(id, (card) => card.problem !== null)).problem!, /no branch "feat\/nowhere"/);
	await ref.edit!({ card: id, base: "" }, context);
	await ref.start!({ card: id }, context);
	const now = await once(id, (card) => card.problem !== null || card.session !== null);
	assert.equal(now.problem, null);
});

it("holds up no other board while one card's setup runs", async () => {
	const slow = await boardOf("Slow");
	const quick = await boardOf("Quick");
	await slow.ref.configure!({ setup: ["sleep 8"] }, context);
	const long = await slow.ref.create!({ title: "Long setup" }, context);
	const short = await quick.ref.create!({ title: "No setup" }, context);
	await slow.ref.start!({ card: long.id }, context);
	await slow.once(long.id, (card) => card.job?.step === "setup");
	await quick.ref.start!({ card: short.id }, context);
	await quick.once(short.id, (card) => card.session !== null);
	const still = slow.ref.cards!.value.find((card) => card.id === long.id)!;
	assert.equal(still.job?.step, "setup", "the other board's card got its session while this one was still set up");
	await slow.ref.stop!({ card: long.id }, context);
});

it("doesn't blame a new start for what the stopped one ran into", async () => {
	const { ref, once } = await boardOf("Restarted early");
	await ref.configure!({ setup: ["sleep 2 && false"] }, context);
	const { id } = await ref.create!({ title: "Early" }, context);
	await ref.start!({ card: id }, context);
	await once(id, (card) => card.job?.step === "setup");
	await ref.stop!({ card: id }, context);
	await ref.configure!({ setup: [] }, context);
	await ref.start!({ card: id }, context);
	const now = await once(id, (card) => card.problem !== null || card.session !== null);
	assert.equal(now.problem, null);
});

it("lands a card, or sends it back with the words, as its review was answered", async () => {
	const { ref, once, client, board } = await boardOf("Reviewed");
	/** A card with committed work in Review, its request answered with `answer`; `session` in place of its own agent. */
	const reviewed = async (title: string, answer: JsonValue, session?: string): Promise<string> => {
		const { id } = await ref.create!({ title }, context);
		await ref.start!({ card: id }, context);
		const card = await once(id, (each) => each.session !== null);
		await writeFile(join(card.worktree, `${title}.txt`), "done\n", "utf8");
		execFileSync("git", ["add", "."], { cwd: card.worktree });
		execFileSync("git", ["commit", "-q", "-m", title], { cwd: card.worktree });
		const input = { board, card: card.id, number: card.number, title, summary: "Did it.", tests: "Ran it." };
		const request = await agentAsks(t.host, card.session!, Review, { input, why: "A test." }, context);
		await t.host.root(async (root) => {
			const store = await root.get(KanbanStore, {});
			const own = (now: Card): Card => ({
				...now,
				status: "review",
				job: null,
				...(session === undefined ? {} : { session: session as never }),
			});
			await changeCard(store, { board, card: card.id }, own, root);
			await store.addReview({ board, card: card.id, request, summary: "Did it.", tests: "Ran it." }, root);
		}, context);
		await withTicks(await client.get(Request, { request }, context), "respond")!.answer({ answer }, context);
		return id;
	};
	const landed = await reviewed("landed", { land: true });
	assert.match((await once(landed, (card) => card.status === "done")).progress, /^Landed /);
	assert.equal(await readFile(join(repo, "landed.txt"), "utf8"), "done\n");

	const back = await once(
		await reviewed("back", { land: false, text: "Name it better." }),
		(card) => card.status === "working",
	);
	assert.deepEqual([back.comments.at(-1)?.text, back.problem], ["Name it better.", null]);

	// Its agent can't be reached: the words stay on the card, which says so instead of looking busy.
	const lost = await reviewed("lost", { land: false, text: "Try again." }, "gone");
	const unheard = await once(lost, (card) => card.status === "working");
	assert.equal(unheard.comments.at(-1)?.text, "Try again.");
	assert.match(unheard.problem ?? "", /could not be told/);
	for (let tries = 0; tries < 50 && (await ref.reviews!({}, context)).length > 0; tries += 1) {
		await new Promise((done) => setTimeout(done, 100));
	}
	assert.deepEqual(await ref.reviews!({}, context), []);
});

/** Why `request` closed, waiting for it; what it is instead when it does not close. */
async function settledAs(request: Awaited<ReturnType<typeof agentAsks>>): Promise<string> {
	const read = () =>
		t.host.root(async (root) => {
			const ref = await root.get(RequestOutcomeOf, { request });
			try {
				const outcome = await until(ref.outcome, () => true, root);
				return outcome.kind === "closed" ? outcome.why : outcome.kind;
			} finally {
				ref.release();
			}
		}, context);
	let now = await read();
	for (let tries = 0; now === "open" && tries < 100; tries += 1) {
		await new Promise((done) => setTimeout(done, 100));
		now = await read();
	}
	return now;
}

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
		const provider = await testModelProvider(
			t,
			{ workspace: project, by: ann, script: ["Heard you.", "Changing it."] },
			context,
		);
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

		// It answered and called no `ready`: nobody works on the card now, and the card says so.
		const rested = await until(
			ref.cards!,
			(cards) => cards.some((card) => card.id === id && card.turnEnded !== undefined),
			context,
		);
		const resting = rested.find((card) => card.id === id)!;
		assert.deepEqual([resting.status, resting.turnEnded?.failed], ["working", undefined]);

		// A plain comment on the work it offered puts the card back in work, and the offer is off the board's reviews.
		const input = { board: board as BoardId, card: id, number: 1, title: "Restarted", summary: "Did it.", tests: "" };
		const request = await agentAsks(t.host, first, Review, { input, why: "A test." }, context);
		await t.host.root(async (root) => {
			const cards = await root.get(KanbanStore, {});
			const at = { board: board as BoardId, card: id };
			await changeCard(cards, at, (now) => ({ ...now, status: "review", turnEnded: undefined }), root);
			await cards.addReview({ ...at, request, summary: "Did it.", tests: "" }, root);
		}, context);
		assert.equal((await ref.reviews!({}, context)).length, 1);
		const back = await ref.comment!({ card: id, text: "One more thing" }, context);
		assert.deepEqual([back.status, back.session, back.problem], ["working", first, null]);
		assert.deepEqual(await ref.reviews!({}, context), []);
		assert.equal(await settledAs(request), "withdrawn", "nobody is asked about work that is being changed");

		// Moved out of Review by hand, its request unanswered: the session no longer waits for a person.
		const moved = await agentAsks(t.host, first, Review, { input, why: "Again." }, context);
		await t.host.root(async (root) => {
			const cards = await root.get(KanbanStore, {});
			const at = { board: board as BoardId, card: id };
			await changeCard(cards, at, (now) => ({ ...now, status: "review", turnEnded: undefined }), root);
			await cards.addReview({ ...at, request: moved, summary: "Did it.", tests: "" }, root);
		}, context);
		await new Promise((done) => setTimeout(done, POLL * 4));
		assert.equal((await ref.reviews!({}, context)).length, 1, "a card in Review keeps its request open");
		await ref.move!({ card: id, status: "done" }, context);
		assert.equal(await settledAs(moved), "withdrawn");
		await ref.move!({ card: id, status: "working" }, context);

		const stopped = await ref.stop!({ card: id }, context);
		assert.deepEqual(stopped.oldSessions, [first]);
		assert.deepEqual(await archived("stopped", 0), [], "a stopped card's session stays readable until it restarts");
		await ref.start!({ card: id }, context);
		const again = await running(first);
		assert.deepEqual(again.oldSessions, []);
		assert.deepEqual(await archived("restarted", 1), [first], "the old session alone, not the new one");
	},
);
