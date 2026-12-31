// Cards in any state, written straight into the store in the test's process: a card that failed, went quiet or was
// stopped takes an agent and time to come by. And a project whose repository has a card's work in a worktree.

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type RequestId,
	type Static,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { RequestOutcomeOf } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, caseServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { type BoardId, type Card, Proposal, Review } from "../contract.ts";
import { KanbanStore } from "../store.ts";

/** Puts `cards` on `board` as they are, their numbers too. */
export async function putCards(board: BoardId, cards: readonly Card[]): Promise<void> {
	await caseServer().host.root(async (root) => {
		const store = await root.get(KanbanStore, {});
		try {
			for (const body of cards) {
				await store.addCard({ board, body }, root);
				await store.putCard({ board, card: body.id, body }, root);
			}
		} finally {
			store.release();
		}
	}, context);
}

/** The cards `board` has now. */
export async function cardsOf(board: BoardId): Promise<readonly Card[]> {
	return caseServer().host.root(async (root) => {
		const store = await root.get(KanbanStore, {});
		try {
			return await store.cardsNow({ board }, root);
		} finally {
			store.release();
		}
	}, context);
}

/** Makes a repository, and a worktree of it with two changed files; answers both folders. */
export async function repository(branch: string): Promise<{ readonly folder: string; readonly worktree: string }> {
	const folder = join(caseServer().dataDir, "kanban-test-repository");
	const worktree = `${folder}-card`;
	const git = (...args: string[]) => execFileSync("git", args, { cwd: folder, stdio: "ignore" });
	mkdirSync(join(folder, "src"), { recursive: true });
	writeFileSync(join(folder, "README.md"), "hello\n");
	writeFileSync(join(folder, "src/app.ts"), "old line\n");
	git("init", "-q", "-b", "main");
	git("add", ".");
	git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "first");
	git("worktree", "add", "-q", "-b", branch, worktree);
	writeFileSync(join(worktree, "README.md"), "hello\nhello\n");
	writeFileSync(join(worktree, "src/app.ts"), "added line\n");
	return { folder, worktree };
}

/** Has the file at `path` of `card`'s worktree hold `text`. */
export async function writeWork(card: Card, path: string, text: string): Promise<void> {
	writeFileSync(join(card.worktree, path), text);
}

/** Commits the file at `path` of `card`'s worktree, and has a new branch `name` hold that commit too. */
export async function branchWith(card: Card, path: string, name: string): Promise<void> {
	const git = (...args: string[]) => execFileSync("git", args, { cwd: card.worktree, stdio: "ignore" });
	git("add", path);
	git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", path);
	git("branch", name);
}

/** Puts `body` in place of the card of its id on `board`. */
export async function changeTo(board: BoardId, body: Card): Promise<void> {
	await caseServer().host.root(async (root) => {
		const store = await root.get(KanbanStore, {});
		try {
			await store.putCard({ board, card: body.id, body }, root);
		} finally {
			store.release();
		}
	}, context);
}

/** Has an agent of a new session in `workspace` offer `card` of `board` for review; answers the ask. */
export async function offered(
	workspace: WorkspaceId,
	person: PersonId,
	board: BoardId,
	card: Card,
): Promise<RequestId> {
	const { host } = caseServer();
	const things = await thingsStore(host, context);
	const by = { kind: "person", person } as const;
	const row = await things.makeWorkspace(
		{ kind: SessionWorkspace.name, name: "Agent", workspace, input: {}, by },
		context,
	);
	const input = { board, card: card.id, number: card.number, title: card.title, summary: "Did it.", tests: "" };
	const ask = () => agentAsks(host, sessionOf(row), Review, { input, why: "A test." }, context);
	// A session's worker takes back, once, as it starts, the reviews no card of its own waits on (`offers-worker.ts`), as
	// `card` is another's: the form would go while the test uses it. It gets one to take back first.
	await settled(await ask());
	return ask();
}

/** Waits until `request` asks nobody any more. */
async function settled(request: RequestId): Promise<void> {
	await caseServer().host.root(async (root) => {
		const ref = await root.get(RequestOutcomeOf, { request });
		try {
			await until(ref.outcome, (outcome) => outcome.kind !== "open", root);
		} finally {
			ref.release();
		}
	}, context);
}

/** Offers `card`, in Review on `board`, as its agent does: the ask, and the board's row for it. */
export async function inReview(
	workspace: WorkspaceId,
	person: PersonId,
	board: BoardId,
	card: Card,
): Promise<RequestId> {
	const request = await offered(workspace, person, board, card);
	await caseServer().host.root(async (root) => {
		const store = await root.get(KanbanStore, {});
		try {
			await store.addReview({ board, card: card.id, request, summary: "Did it.", tests: "" }, root);
		} finally {
			store.release();
		}
	}, context);
	return request;
}

/** What `request` was answered with; undefined while it waits. */
export async function answerOf(request: RequestId): Promise<unknown> {
	return caseServer().host.root(async (root) => {
		const ref = await root.get(RequestOutcomeOf, { request });
		try {
			const outcome = await until(ref.outcome, () => true, root);
			return outcome.kind === "resolved" ? outcome.result : undefined;
		} finally {
			ref.release();
		}
	}, context);
}

/** Has an agent of a new session in `workspace` propose `cards` for `board`; answers the ask. */
export async function proposed(
	workspace: WorkspaceId,
	person: PersonId,
	board: BoardId,
	cards: Static<typeof Proposal.input>["cards"],
): Promise<RequestId> {
	const { host } = caseServer();
	const things = await thingsStore(host, context);
	const by = { kind: "person", person } as const;
	const row = await things.makeWorkspace(
		{ kind: SessionWorkspace.name, name: "Chat", workspace, input: {}, by },
		context,
	);
	return agentAsks(host, sessionOf(row), Proposal, { input: { board, cards }, why: "A test." }, context);
}
