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

/** The commit `branch` is at. */
export async function headOf(run: Run, repo: Repo, branch: string): Promise<string> {
	const commit = await commitOf(run, repo, `refs/heads/${branch}`);
	if (commit === undefined) throw new GitError(`There is no branch "${branch}" in ${repo.top}.`);
	return commit;
}

/**
 * Removes a card's worktree and branch, given the commit `head` whose work is known to be safe. Answers why it left them
 * instead: someone committed since, or the worktree can't go (it has changes no commit holds).
 */
export async function clearCardWork(
	run: Run,
	repo: Repo,
	work: { readonly worktree: string; readonly branch: string; readonly head: string },
): Promise<string | undefined> {
	if ((await headOf(run, repo, work.branch)) !== work.head) return `${work.branch} has newer commits`;
	const removed = await git(run, repo.top, ["worktree", "remove", work.worktree]);
	if (removed.code !== 0) return resultText(removed) || "the worktree could not be removed";
	// Deleted only while it is still at `head`: a commit made a moment ago keeps its branch.
	await git(run, repo.top, ["update-ref", "-d", `refs/heads/${work.branch}`, work.head]);
	return undefined;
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

/** One changed file, as `git diff --numstat` counts it: `-` counts mean binary. */
export type ChangeFile = {
	readonly path: string;
	readonly additions: number | null;
	readonly deletions: number | null;
	/** Its `git status --porcelain` code, e.g. ` M`, `??`, `A `. */
	readonly status: string;
};

/** A card's work against its base: the files it touched and the patch, bounded. */
export type Changes = {
	readonly branch: string;
	readonly base: string;
	readonly files: readonly ChangeFile[];
	readonly patch: string;
	/** Whether the patch was cut at `PATCH_MAX`; the files still list whole. */
	readonly truncated: boolean;
};

/** How much of a patch travels to the page: enough for a real review, small enough not to stall it. */
export const PATCH_MAX = 200_000;

/**
 * What the worktree changed against `base`: committed work and uncommitted edits, plus the untracked files git's diff
 * would leave out. Read only; nothing here writes to the repository.
 */
export async function changesOf(run: Run, worktree: string, base: string): Promise<Changes> {
	const branch = (await run(["git", "rev-parse", "--abbrev-ref", "HEAD"], { cwd: worktree })).out.trim();
	const numstat = await run(["git", "diff", "--numstat", base], { cwd: worktree });
	const status = await run(["git", "status", "--porcelain"], { cwd: worktree });
	const untracked = await run(["git", "ls-files", "--others", "--exclude-standard"], { cwd: worktree });
	const patch = await run(["git", "diff", base], { cwd: worktree });
	const counts = new Map<string, { additions: number | null; deletions: number | null }>();
	for (const line of numstat.out.split("\n")) {
		const [adds, dels, ...rest] = line.split("\t");
		const path = rest.join("\t").trim();
		if (path === "") continue;
		counts.set(path, {
			additions: adds === "-" ? null : Number(adds),
			deletions: dels === "-" ? null : Number(dels),
		});
	}
	const codes = new Map<string, string>();
	for (const line of status.out.split("\n")) {
		if (line.trim() === "") continue;
		codes.set(line.slice(3).trim(), line.slice(0, 2));
	}
	const paths = new Set<string>([...counts.keys(), ...codes.keys()]);
	for (const line of untracked.out.split("\n")) {
		const path = line.trim();
		if (path !== "") paths.add(path);
	}
	const files = [...paths]
		.sort((left, right) => left.localeCompare(right))
		.map((path) => {
			const counted = counts.get(path);
			return {
				path,
				additions: counted?.additions ?? (codes.get(path) === "??" ? null : 0),
				deletions: counted?.deletions ?? (codes.get(path) === "??" ? null : 0),
				status: codes.get(path) ?? "  ",
			};
		});
	return {
		branch,
		base,
		files,
		patch: patch.out.length > PATCH_MAX ? patch.out.slice(0, PATCH_MAX) : patch.out,
		truncated: patch.out.length > PATCH_MAX,
	};
}

/** How a card's work joins the base: one squashed commit, a merge commit, or its own commits replayed on the base. */
export type LandShape = "squash" | "merge" | "rebase";

/** What a landing needs: where the card's work sits, the base it joins, its shape and the commit's message. */
export type Landing = {
	readonly worktree: string;
	readonly branch: string;
	readonly base: string;
	readonly shape: LandShape;
	readonly message: string;
};

/**
 * The tree of `branch` merged into `baseCommit`, made without touching a checkout. The branch's own tree would not do:
 * it is the project as it stood when the card started, so committing it on a base that moved undoes what landed since.
 */
async function mergedTree(run: Run, repo: Repo, base: string, baseCommit: string, branch: string): Promise<string> {
	const merge = await run(["git", "merge-tree", "--write-tree", "--name-only", "--no-messages", baseCommit, branch], {
		cwd: repo.top,
	});
	const [tree = "", ...files] = merge.out.trim().split("\n");
	// 1 is a merge with conflicts; anything else is git failing, as one older than 2.38 does without `--write-tree`.
	if (merge.code === 1 && files.length > 0) {
		throw new Error(
			`The card conflicts with ${base}; merge ${base} into the card's branch, fix the conflict and land it again:\n${files.join("\n")}`,
		);
	}
	if (merge.code !== 0) {
		throw new Error(`Could not merge the card with ${base} (this needs Git 2.38 or later):\n${resultText(merge)}`);
	}
	return tree;
}

/**
 * Lands a card's work on `base`, in the project folder when git needs the branch checked out there and through the
 * ref otherwise. Refuses before changing anything it cannot finish: a merge or a rebase with the base checked out
 * nowhere would leave the base unmoved after touching the worktree, so it says so instead. Answers the commit the base
 * now holds.
 */
export async function landCardWork(run: Run, repo: Repo, landing: Landing): Promise<{ landed: string }> {
	const baseCommit = await baseCommitOf(run, repo, landing.base);
	const head = await run(["git", "symbolic-ref", "--short", "-q", "HEAD"], { cwd: repo.top });
	const checkedOut = head.code === 0 && head.out.trim() === landing.base;
	if (landing.shape === "squash") {
		const tree = await mergedTree(run, repo, landing.base, baseCommit, landing.branch);
		const commit = await run(
			[
				"git",
				"-c",
				"user.name=Kanban",
				"-c",
				"user.email=kanban@localhost",
				"commit-tree",
				tree,
				"-p",
				baseCommit,
				"-m",
				landing.message,
			],
			{ cwd: repo.top },
		);
		if (commit.code !== 0) throw new Error(commit.err.trim() || "Could not build the landing commit.");
		const landed = commit.out.trim();
		if (checkedOut) {
			const merge = await run(["git", "merge", "--ff-only", "--quiet", landed], { cwd: repo.top });
			if (merge.code !== 0) throw new Error(merge.err.trim() || "The project has edits that overlap this card.");
		} else {
			const update = await run(["git", "update-ref", `refs/heads/${landing.base}`, landed, baseCommit], {
				cwd: repo.top,
			});
			if (update.code !== 0) throw new Error(update.err.trim() || "Could not move the base branch.");
		}
		return { landed };
	}
	if (!checkedOut) {
		throw new Error(
			`A ${landing.shape} landing needs ${landing.base} checked out in the project folder; commit nothing else there and land again, or land squashed.`,
		);
	}
	if (landing.shape === "merge") {
		const merge = await run(["git", "merge", "--no-ff", "--quiet", "-m", landing.message, landing.branch], {
			cwd: repo.top,
		});
		if (merge.code !== 0) {
			await run(["git", "merge", "--abort"], { cwd: repo.top });
			throw new Error(merge.err.trim() || "The card conflicts with the base; land it after fixing the conflict.");
		}
		const merged = await run(["git", "rev-parse", "HEAD"], { cwd: repo.top });
		return { landed: merged.out.trim() };
	}
	// Rebase: the card's own commits replay onto the base in its worktree, then the base moves forward to them.
	const rebase = await run(["git", "rebase", landing.base], { cwd: landing.worktree });
	if (rebase.code !== 0) {
		await run(["git", "rebase", "--abort"], { cwd: landing.worktree });
		throw new Error(
			rebase.err.trim() || "The card does not rebase onto the base; land it after fixing the conflict.",
		);
	}
	const replay = await run(["git", "rev-parse", landing.branch], { cwd: repo.top });
	if (replay.code !== 0) throw new Error(replay.err.trim() || "Could not read the rebased branch.");
	const landed = replay.out.trim();
	const merge = await run(["git", "merge", "--ff-only", "--quiet", landed], { cwd: repo.top });
	if (merge.code !== 0) throw new Error(merge.err.trim() || "The project has edits that overlap this card.");
	return { landed };
}

/** Runs a board's checks in `cwd`, stopping at the first that fails, and names the command and its output. */
export async function runChecks(run: Run, cwd: string, checks: readonly string[]): Promise<void> {
	for (const check of checks) {
		const command = check.trim();
		if (command === "") continue;
		const done = await run(command, { cwd, timeout: 600_000 });
		if (done.code !== 0) {
			throw new Error(`Check failed: ${command}\n${`${done.out}\n${done.err}`.trim().slice(-4_000)}`);
		}
	}
}

/**
 * Opens a pull request for the card's branch with `gh`, answering its address. Used instead of landing when the board
 * publishes pull requests: the branch is pushed and the base is left for the review to merge.
 */
export async function openPullRequest(
	run: Run,
	repo: Repo,
	pr: { branch: string; base: string; title: string; body: string },
): Promise<string> {
	const pushed = await run(["git", "push", "--quiet", "-u", "origin", pr.branch], { cwd: repo.top, timeout: 120_000 });
	if (pushed.code !== 0) throw new Error(resultText(pushed) || `Could not push ${pr.branch}.`);
	const created = await run(
		["gh", "pr", "create", "--head", pr.branch, "--base", pr.base, "--title", pr.title, "--body", pr.body],
		{ cwd: repo.top, timeout: 120_000 },
	);
	if (created.code !== 0) throw new Error(resultText(created) || "Could not open the pull request.");
	const url = created.out
		.trim()
		.split("\n")
		.map((line) => line.trim())
		.reverse()
		.find((line) => line.startsWith("http"));
	if (url === undefined) throw new Error("The pull request opened, but its address was not printed.");
	return url;
}
