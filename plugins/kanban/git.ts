// Small Git helpers for the card lifecycle: resolve the repository, pick the base branch, create or find a
// worktree, and run configured commands. Every function is idempotent so a failed start job can run again.

export type RunResult = { readonly code: number; readonly out: string; readonly err: string };
export type Run = (
	command: string | readonly string[],
	options: { readonly cwd: string; readonly timeout?: number },
) => Promise<RunResult>;

export type Repo = { readonly top: string; readonly common: string };

export class GitError extends Error {}

function resultText(answer: RunResult): string {
	return (answer.err.trim() || answer.out.trim()).slice(-4000);
}

async function git(run: Run, cwd: string, args: readonly string[]): Promise<RunResult> {
	return await run(["git", ...args], { cwd, timeout: 5 * 60_000 });
}

async function must(run: Run, cwd: string, args: readonly string[]): Promise<string> {
	const answer = await git(run, cwd, args);
	if (answer.code !== 0) throw new GitError(resultText(answer) || `git ${args[0]} failed`);
	return answer.out.trim();
}

/** The repository containing `folder`, or undefined when the folder is not in one. */
export async function repoOf(run: Run, folder: string): Promise<Repo | undefined> {
	const top = await git(run, folder, ["rev-parse", "--show-toplevel"]);
	if (top.code !== 0) return undefined;
	const common = await must(run, folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
	return { top: top.out.trim(), common };
}

async function commitOf(run: Run, repo: Repo, ref: string): Promise<string | undefined> {
	const answer = await git(run, repo.top, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
	return answer.code === 0 ? answer.out.trim() : undefined;
}

/** The branch to start and land on: `asked`, else origin's default, main, master, or the checked-out branch. */
export async function baseBranch(run: Run, repo: Repo, asked: string): Promise<string> {
	if (asked !== "") {
		if ((await commitOf(run, repo, `refs/heads/${asked}`)) === undefined) {
			throw new GitError(`There is no branch "${asked}" in ${repo.top}.`);
		}
		return asked;
	}
	const remote = await git(run, repo.top, ["symbolic-ref", "--short", "--quiet", "refs/remotes/origin/HEAD"]);
	const candidates = [...(remote.code === 0 ? [remote.out.trim().replace(/^origin\//, "")] : []), "main", "master"];
	for (const name of candidates) {
		if ((await commitOf(run, repo, `refs/heads/${name}`)) !== undefined) return name;
	}
	const head = await git(run, repo.top, ["symbolic-ref", "--short", "--quiet", "HEAD"]);
	const name = head.out.trim();
	if (head.code === 0 && name !== "" && (await commitOf(run, repo, `refs/heads/${name}`)) !== undefined) {
		return name;
	}
	throw new GitError("The repository has no commit to start from yet.");
}

/** A stable branch/worktree slug for a card title. */
export function slug(title: string): string {
	const text = title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40);
	return text === "" ? "card" : text;
}

/** Where the card's worktree goes: `folder` relative to the repository unless it is an absolute path. */
export function worktreePath(repo: Repo, folder: string, name: string): string {
	const base = (folder === "" ? ".worktrees" : folder).replace(/\/+$/, "");
	if (base.startsWith("/")) return `${base}/${name}`;
	const parts: string[] = [];
	for (const part of `${repo.top}/${base}/${name}`.split("/")) {
		if (part === "" || part === ".") continue;
		if (part === "..") parts.pop();
		else parts.push(part);
	}
	return `/${parts.join("/")}`;
}

async function listedWorktrees(run: Run, repo: Repo): Promise<{ path: string; branch: string | undefined }[]> {
	const out = await must(run, repo.top, ["worktree", "list", "--porcelain"]);
	return out.split("\n\n").flatMap((block) => {
		const lines = block.split("\n");
		const path = lines.find((line) => line.startsWith("worktree "))?.slice(9);
		const branch = lines.find((line) => line.startsWith("branch refs/heads/"))?.slice(18);
		return path === undefined ? [] : [{ path, branch }];
	});
}

async function excludeInsideRepo(run: Run, repo: Repo, path: string): Promise<void> {
	if (!path.startsWith(`${repo.top}/`)) return;
	const relative = path.slice(repo.top.length + 1, path.lastIndexOf("/"));
	if (relative === "") return;
	const file = `${repo.common}/info/exclude`;
	const line = `/${relative}/`;
	const answer = await run(
		[
			"sh",
			"-c",
			'mkdir -p "$(dirname "$1")" && touch "$1" && { grep -qxF "$2" "$1" || printf "\\n%s\\n" "$2" >> "$1"; }',
			"sh",
			file,
			line,
		],
		{ cwd: repo.top, timeout: 30_000 },
	);
	if (answer.code !== 0) throw new GitError(resultText(answer) || "Could not update .git/info/exclude");
}

/** The base commit of the branch `base`. */
export async function baseCommitOf(run: Run, repo: Repo, base: string): Promise<string> {
	const commit = await commitOf(run, repo, `refs/heads/${base}`);
	if (commit === undefined) throw new GitError(`There is no branch "${base}" in ${repo.top}.`);
	return commit;
}

/** Creates the branch/worktree for `place`, or finds the ones an earlier attempt made. */
export async function ensureWorktree(
	run: Run,
	repo: Repo,
	place: { readonly branch: string; readonly path: string; readonly base: string },
): Promise<void> {
	await git(run, repo.top, ["worktree", "prune"]);
	const listed = await listedWorktrees(run, repo);
	if (listed.some((each) => each.branch === place.branch)) return;
	await excludeInsideRepo(run, repo, place.path);
	if ((await commitOf(run, repo, `refs/heads/${place.branch}`)) !== undefined) {
		await must(run, repo.top, ["worktree", "add", "--quiet", place.path, place.branch]);
		return;
	}
	await must(run, repo.top, [
		"worktree",
		"add",
		"--quiet",
		"--no-track",
		"-b",
		place.branch,
		place.path,
		`refs/heads/${place.base}`,
	]);
}

/** Runs the board's setup commands in `cwd`; the first failure's output is thrown. */
export async function runCommands(run: Run, cwd: string, commands: readonly string[]): Promise<void> {
	for (const command of commands) {
		const answer = await run(command, { cwd, timeout: 30 * 60_000 });
		if (answer.code !== 0) {
			throw new GitError(`Command failed: ${command}\n${resultText(answer)}`.trim());
		}
	}
}
