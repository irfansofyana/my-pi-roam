// The board's Git helpers against a real temporary repository: repository/base discovery, a card worktree, the
// worktree excluded from the project's status, idempotent retry, and a setup command in the new worktree.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	baseBranch,
	baseCommitOf,
	changesOf,
	clearCardWork,
	ensureWorktree,
	headOf,
	landCardWork,
	openPullRequest,
	type Run,
	repoOf,
	runCommands,
	worktreePath,
} from "../git.ts";

function runFor(): Run {
	const exec = (file: string, args: string[], cwd: string) =>
		new Promise<{ code: number; out: string; err: string }>((resolve) => {
			execFile(
				file,
				args,
				{ cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" } },
				(error, stdout, stderr) => {
					const code =
						error === null
							? 0
							: typeof (error as { code?: unknown }).code === "number"
								? (error as { code: number }).code
								: 1;
					resolve({ code, out: String(stdout), err: String(stderr) });
				},
			);
		});
	return async (command, options) => {
		if (typeof command === "string") {
			const answer = await new Promise<string>((resolve) => {
				execFile("/bin/sh", ["-c", command], { cwd: options.cwd }, (error, stdout, stderr) => {
					resolve(`${error ? String((error as { code?: number }).code ?? 1) : "0"}\n${stdout}\n${stderr}`);
				});
			});
			const [code, ...rest] = answer.split("\n");
			return { code: Number(code), out: rest.join("\n"), err: "" };
		}
		return await exec(command[0]!, command.slice(1), options.cwd);
	};
}

it("finds the repository, creates a card worktree idempotently, and runs a setup command in it", async () => {
	const root = await mkdtemp(join(tmpdir(), "kanban-git-"));
	try {
		const run = runFor();
		assert.equal((await run(["git", "init", "-q", "-b", "main"], { cwd: root })).code, 0);
		assert.equal((await run(["git", "config", "user.email", "test@example.com"], { cwd: root })).code, 0);
		assert.equal((await run(["git", "config", "user.name", "Test"], { cwd: root })).code, 0);
		await writeFile(join(root, "README.md"), "hello\n", "utf8");
		assert.equal((await run(["git", "add", "README.md"], { cwd: root })).code, 0);
		assert.equal((await run(["git", "commit", "-q", "-m", "first"], { cwd: root })).code, 0);

		const repo = await repoOf(run, root);
		assert.ok(repo !== undefined);
		const base = await baseBranch(run, repo, "");
		assert.equal(base, "main");
		const baseCommit = await baseCommitOf(run, repo, base);
		const path = worktreePath(repo, ".worktrees", "1-first-card");
		await ensureWorktree(run, repo, { branch: "card/1-first-card", path, base });
		await ensureWorktree(run, repo, { branch: "card/1-first-card", path, base });

		const inside = await run(["git", "rev-parse", "--abbrev-ref", "HEAD"], { cwd: path });
		assert.equal(inside.code, 0);
		assert.equal(inside.out.trim(), "card/1-first-card");
		const status = await run(["git", "status", "--porcelain"], { cwd: root });
		assert.equal(status.out.trim(), "");
		await runCommands(run, path, ["test -f README.md && echo prepared > marker.txt"]);
		const marker = await run(["cat", "marker.txt"], { cwd: path });
		assert.equal(marker.out.trim(), "prepared");
		assert.equal(baseCommit.length >= 40, true);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

it("removes a card's worktree and branch only while they hold nothing new", async () => {
	const root = await mkdtemp(join(tmpdir(), "kanban-git-"));
	try {
		const run = runFor();
		const git = async (cwd: string, ...args: string[]) => {
			const answer = await run(["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
				cwd,
			});
			assert.equal(answer.code, 0, answer.err);
			return answer.out.trim();
		};
		await git(root, "init", "-q", "-b", "main");
		await git(root, "commit", "-q", "--allow-empty", "-m", "first");
		const repo = (await repoOf(run, root))!;
		const branch = "card/1-late";
		const worktree = worktreePath(repo, ".worktrees", "1-late");
		await ensureWorktree(run, repo, { branch, path: worktree, base: "main" });
		const checked = await headOf(run, repo, branch);

		// The agent commits after the look that found nothing unlanded.
		await writeFile(join(worktree, "late.txt"), "late\n", "utf8");
		await git(worktree, "add", "late.txt");
		await git(worktree, "commit", "-q", "-m", "late");
		assert.match((await clearCardWork(run, repo, { worktree, branch, head: checked })) ?? "", /newer commits/);
		assert.equal(await readFile(join(worktree, "late.txt"), "utf8"), "late\n");

		// Work no commit holds stays as well.
		const head = await headOf(run, repo, branch);
		await writeFile(join(worktree, "draft.txt"), "draft\n", "utf8");
		assert.notEqual(await clearCardWork(run, repo, { worktree, branch, head }), undefined);
		assert.equal(await headOf(run, repo, branch), head);

		await rm(join(worktree, "draft.txt"));
		assert.equal(await clearCardWork(run, repo, { worktree, branch, head }), undefined);
		assert.equal(await git(root, "branch", "--list", branch), "");
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

it("reads a card's changes against its base: committed work, edits and untracked files", async () => {
	const root = await mkdtemp(join(tmpdir(), "kanban-changes-"));
	try {
		const run = runFor();
		assert.equal((await run(["git", "init", "-q", "-b", "main"], { cwd: root })).code, 0);
		await run(["git", "config", "user.email", "test@example.com"], { cwd: root });
		await run(["git", "config", "user.name", "Test"], { cwd: root });
		await writeFile(join(root, "README.md"), "hello\n", "utf8");
		await run(["git", "add", "README.md"], { cwd: root });
		await run(["git", "commit", "-q", "-m", "first"], { cwd: root });
		const repo = await repoOf(run, root);
		assert.ok(repo !== undefined);
		const path = worktreePath(repo, ".worktrees", "1-changes");
		await ensureWorktree(run, repo, { branch: "card/1-changes", path, base: "main" });

		// One committed change in the card's worktree, one edit left uncommitted, one untracked file.
		await writeFile(join(path, "README.md"), "hello\nworld\n", "utf8");
		await writeFile(join(path, "kept.txt"), "one\n", "utf8");
		await run(["git", "add", "README.md", "kept.txt"], { cwd: path });
		await run(["git", "commit", "-q", "-m", "card work"], { cwd: path });
		await writeFile(join(path, "kept.txt"), "one\ntwo\nthree\n", "utf8");
		await writeFile(join(path, "new-file.txt"), "fresh\n", "utf8");

		const changes = await changesOf(run, path, "main");
		assert.equal(changes.branch, "card/1-changes");
		assert.equal(changes.truncated, false);
		const byPath = new Map(changes.files.map((file) => [file.path, file]));
		assert.deepEqual([...byPath.keys()], ["kept.txt", "new-file.txt", "README.md"]);
		assert.equal(byPath.get("README.md")?.additions, 1);
		assert.equal(byPath.get("kept.txt")?.additions, 3);
		assert.equal(byPath.get("new-file.txt")?.status, "??");
		assert.match(changes.patch, /\+world/);
		assert.match(changes.patch, /\+three/);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

it("lands a card squashed, rebased or merged, and refuses a shape it cannot finish", async () => {
	const root = await mkdtemp(join(tmpdir(), "kanban-land-"));
	try {
		const run = runFor();
		await run(["git", "init", "-q", "-b", "main"], { cwd: root });
		await run(["git", "config", "user.email", "test@example.com"], { cwd: root });
		await run(["git", "config", "user.name", "Test"], { cwd: root });
		await writeFile(join(root, "README.md"), "hello\n", "utf8");
		await run(["git", "add", "README.md"], { cwd: root });
		await run(["git", "commit", "-q", "-m", "first"], { cwd: root });
		const repo = await repoOf(run, root);
		assert.ok(repo !== undefined);
		const path = worktreePath(repo, ".worktrees", "1-land");
		await ensureWorktree(run, repo, { branch: "card/1-land", path, base: "main" });
		await writeFile(join(path, "card.txt"), "the card\n", "utf8");
		await run(["git", "add", "card.txt"], { cwd: path });
		await run(["git", "commit", "-q", "-m", "card work"], { cwd: path });

		const squashed = await landCardWork(run, repo, {
			worktree: path,
			branch: "card/1-land",
			base: "main",
			shape: "squash",
			message: "Land #1",
		});
		assert.equal((await run(["git", "rev-parse", "main"], { cwd: root })).out.trim(), squashed.landed);
		const subject = await run(["git", "log", "-1", "--format=%s", "main"], { cwd: root });
		assert.equal(subject.out.trim(), "Land #1");
		const files = await run(["git", "ls-tree", "--name-only", "main"], { cwd: root });
		assert.match(files.out, /card\.txt/);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
	const rebaseRoot = await mkdtemp(join(tmpdir(), "kanban-rebase-"));
	try {
		const run = runFor();
		await run(["git", "init", "-q", "-b", "main"], { cwd: rebaseRoot });
		await run(["git", "config", "user.email", "test@example.com"], { cwd: rebaseRoot });
		await run(["git", "config", "user.name", "Test"], { cwd: rebaseRoot });
		await writeFile(join(rebaseRoot, "README.md"), "hello\n", "utf8");
		await run(["git", "add", "README.md"], { cwd: rebaseRoot });
		await run(["git", "commit", "-q", "-m", "first"], { cwd: rebaseRoot });
		const repo = await repoOf(run, rebaseRoot);
		assert.ok(repo !== undefined);
		const path = worktreePath(repo, ".worktrees", "2-rebase");
		await ensureWorktree(run, repo, { branch: "card/2-rebase", path, base: "main" });
		await writeFile(join(path, "card.txt"), "the card\n", "utf8");
		await run(["git", "add", "card.txt"], { cwd: path });
		await run(["git", "commit", "-q", "-m", "card work"], { cwd: path });
		const rebased = await landCardWork(run, repo, {
			worktree: path,
			branch: "card/2-rebase",
			base: "main",
			shape: "rebase",
			message: "Land #2",
		});
		const subject = await run(["git", "log", "-1", "--format=%s", "main"], { cwd: rebaseRoot });
		assert.equal(subject.out.trim(), "card work", "the card's own commit lands");
		assert.equal((await run(["git", "rev-parse", "main"], { cwd: rebaseRoot })).out.trim(), rebased.landed);
	} finally {
		await rm(rebaseRoot, { recursive: true, force: true });
	}
	const mergeRoot = await mkdtemp(join(tmpdir(), "kanban-merge-"));
	try {
		const run = runFor();
		await run(["git", "init", "-q", "-b", "main"], { cwd: mergeRoot });
		await run(["git", "config", "user.email", "test@example.com"], { cwd: mergeRoot });
		await run(["git", "config", "user.name", "Test"], { cwd: mergeRoot });
		await writeFile(join(mergeRoot, "README.md"), "hello\n", "utf8");
		await run(["git", "add", "README.md"], { cwd: mergeRoot });
		await run(["git", "commit", "-q", "-m", "first"], { cwd: mergeRoot });
		const repo = await repoOf(run, mergeRoot);
		assert.ok(repo !== undefined);
		const path = worktreePath(repo, ".worktrees", "3-merge");
		await ensureWorktree(run, repo, { branch: "card/3-merge", path, base: "main" });
		await writeFile(join(path, "card.txt"), "the card\n", "utf8");
		await run(["git", "add", "card.txt"], { cwd: path });
		await run(["git", "commit", "-q", "-m", "card work"], { cwd: path });
		const merged = await landCardWork(run, repo, {
			worktree: path,
			branch: "card/3-merge",
			base: "main",
			shape: "merge",
			message: "Land #3",
		});
		const parents = await run(["git", "log", "-1", "--format=%p", "main"], { cwd: mergeRoot });
		assert.equal(parents.out.trim().split(" ").length, 2, "a merge commit has two parents");
		assert.equal((await run(["git", "rev-parse", "main"], { cwd: mergeRoot })).out.trim(), merged.landed);

		// A merge with the base checked out nowhere is refused before anything moves.
		await run(["git", "checkout", "-q", "--detach"], { cwd: mergeRoot });
		await assert.rejects(
			landCardWork(run, repo, {
				worktree: path,
				branch: "card/3-merge",
				base: "main",
				shape: "merge",
				message: "Land #3 again",
			}),
			/checked out in the project folder/,
		);
	} finally {
		await rm(mergeRoot, { recursive: true, force: true });
	}
});

it("opens a pull request for a card's branch with gh, answering its address", async () => {
	const root = await mkdtemp(join(tmpdir(), "kanban-pr-"));
	const bin = await mkdtemp(join(tmpdir(), "kanban-gh-"));
	const before = process.env.PATH;
	try {
		// A stand-in gh: prints the address a real one would, and records what it was asked.
		const asked = join(bin, "asked.txt");
		await writeFile(
			join(bin, "gh"),
			`#!/bin/sh\nprintf '%s' "$*" > ${asked}\necho https://github.com/owner/repo/pull/7\n`,
			"utf8",
		);
		await chmod(join(bin, "gh"), 0o755);
		process.env.PATH = `${bin}:${before ?? ""}`;
		const run = runFor();
		await run(["git", "init", "-q", "-b", "main"], { cwd: root });
		await run(["git", "config", "user.email", "test@example.com"], { cwd: root });
		await run(["git", "config", "user.name", "Test"], { cwd: root });
		await writeFile(join(root, "README.md"), "hello\n", "utf8");
		await run(["git", "add", "README.md"], { cwd: root });
		await run(["git", "commit", "-q", "-m", "first"], { cwd: root });
		const repo = await repoOf(run, root);
		assert.ok(repo !== undefined);
		// A remote to push to, so the push half is real.
		const remote = await mkdtemp(join(tmpdir(), "kanban-remote-"));
		await run(["git", "init", "-q", "--bare", "-b", "main"], { cwd: remote });
		await run(["git", "remote", "add", "origin", remote], { cwd: root });
		const path = worktreePath(repo, ".worktrees", "4-pr");
		await ensureWorktree(run, repo, { branch: "card/4-pr", path, base: "main" });
		await writeFile(join(path, "card.txt"), "the card\n", "utf8");
		await run(["git", "add", "card.txt"], { cwd: path });
		await run(["git", "commit", "-q", "-m", "card work"], { cwd: path });

		const url = await openPullRequest(run, repo, {
			branch: "card/4-pr",
			base: "main",
			title: "Land #4",
			body: "The card's work.",
		});
		assert.equal(url, "https://github.com/owner/repo/pull/7");
		const recorded = await readFile(asked, "utf8");
		assert.match(recorded, /pr create --head card\/4-pr --base main --title Land #4 --body The card's work\./);
		await rm(remote, { recursive: true, force: true });
	} finally {
		process.env.PATH = before;
		await rm(bin, { recursive: true, force: true });
		await rm(root, { recursive: true, force: true });
	}
});

/** A repository with two cards started from the same base, each with `files` committed on its own branch. */
async function twoCards(
	run: Run,
	root: string,
	files: { readonly a: Record<string, string>; readonly b: Record<string, string> },
) {
	await run(["git", "init", "-q", "-b", "main"], { cwd: root });
	await run(["git", "config", "user.email", "test@example.com"], { cwd: root });
	await run(["git", "config", "user.name", "Test"], { cwd: root });
	await writeFile(join(root, "README.md"), "hello\n", "utf8");
	await run(["git", "add", "README.md"], { cwd: root });
	await run(["git", "commit", "-q", "-m", "first"], { cwd: root });
	const repo = await repoOf(run, root);
	assert.ok(repo !== undefined);
	const card = async (name: "a" | "b") => {
		const worktree = worktreePath(repo, ".worktrees", name);
		const branch = `card/${name}`;
		await ensureWorktree(run, repo, { branch, path: worktree, base: "main" });
		for (const [file, text] of Object.entries(files[name])) await writeFile(join(worktree, file), text, "utf8");
		await run(["git", "add", "-A"], { cwd: worktree });
		assert.equal((await run(["git", "commit", "-q", "-m", `card ${name}`], { cwd: worktree })).code, 0);
		return { worktree, branch, base: "main", shape: "squash" as const, message: `Land ${name}` };
	};
	return { repo, a: await card("a"), b: await card("b") };
}

for (const checkedOut of [true, false]) {
	it(`squashes a card onto a base that moved, keeping what landed before it (base ${checkedOut ? "" : "not "}checked out)`, async () => {
		const root = await mkdtemp(join(tmpdir(), "kanban-moved-"));
		try {
			const run = runFor();
			const { repo, a, b } = await twoCards(run, root, {
				a: { "a.txt": "from a\n", "README.md": "hello from a\n" },
				b: { "b.txt": "from b\n" },
			});
			if (!checkedOut) await run(["git", "checkout", "-q", "--detach"], { cwd: root });
			const first = await landCardWork(run, repo, a);
			const second = await landCardWork(run, repo, b);
			const show = async (file: string) => (await run(["git", "show", `main:${file}`], { cwd: root })).out;
			assert.equal(await show("a.txt"), "from a\n", "the first card's new file stays");
			assert.equal(await show("README.md"), "hello from a\n", "the first card's edit stays");
			assert.equal(await show("b.txt"), "from b\n");
			const log = await run(["git", "log", "--format=%H %P", "-1", "main"], { cwd: root });
			assert.equal(log.out.trim(), `${second.landed} ${first.landed}`, "one commit on top of the first");
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
}

it("refuses to squash a card that conflicts with its base, names the files and changes nothing", async () => {
	const root = await mkdtemp(join(tmpdir(), "kanban-conflict-"));
	try {
		const run = runFor();
		const { repo, a, b } = await twoCards(run, root, {
			a: { "README.md": "hello from a\n" },
			b: { "README.md": "hello from b\n", "b.txt": "from b\n" },
		});
		const { landed } = await landCardWork(run, repo, a);
		await assert.rejects(landCardWork(run, repo, b), (error: Error) => {
			assert.match(error.message, /conflicts with main/);
			assert.match(error.message, /README\.md/);
			assert.doesNotMatch(error.message, /b\.txt/);
			return true;
		});
		assert.equal((await run(["git", "rev-parse", "main"], { cwd: root })).out.trim(), landed);
		assert.equal((await run(["git", "status", "--porcelain"], { cwd: root })).out.trim(), "");
		assert.equal((await run(["git", "status", "--porcelain"], { cwd: b.worktree })).out.trim(), "");
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
