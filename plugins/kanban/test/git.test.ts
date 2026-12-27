// The board's Git helpers against a real temporary repository: repository/base discovery, a card worktree, the
// worktree excluded from the project's status, idempotent retry, and a setup command in the new worktree.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { baseBranch, baseCommitOf, ensureWorktree, type Run, repoOf, runCommands, worktreePath } from "../git.ts";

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
