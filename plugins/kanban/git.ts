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
			throw new GitError(
				`There is no branch "${asked}" in ${repo.top}. Pick another to start from, on the card or in the board's settings.`,
			);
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

/** The ref origin's branch `name` has here, asking origin for one this repository has not seen; undefined for none. */
async function onOrigin(run: Run, repo: Repo, name: string): Promise<string | undefined> {
	const remote = `refs/remotes/origin/${name}`;
	if ((await commitOf(run, repo, remote)) !== undefined) return remote;
	await git(run, repo.top, ["fetch", "--quiet", "origin", `+refs/heads/${name}:${remote}`]);
	return (await commitOf(run, repo, remote)) === undefined ? undefined : remote;
}

/** `baseBranch` to compare with only: its name, and the ref to read, origin's while the branch is not here. */
export async function baseToRead(
	run: Run,
	repo: Repo,
	asked: string,
): Promise<{ readonly name: string; readonly ref: string }> {
	if (asked !== "" && (await commitOf(run, repo, `refs/heads/${asked}`)) === undefined) {
		const ref = await onOrigin(run, repo, asked);
		if (ref !== undefined) return { name: asked, ref };
	}
	const name = await baseBranch(run, repo, asked);
	return { name, ref: name };
}

/**
 * Makes the branch `name` here when only origin has it, asking origin for one this repository has not seen. Leaves a
 * branch that is here as it stands, and one that is nowhere to `baseBranch`, which says so.
 */
export async function bringBranch(run: Run, repo: Repo, name: string): Promise<void> {
	if (name === "" || (await commitOf(run, repo, `refs/heads/${name}`)) !== undefined) return;
	const remote = await onOrigin(run, repo, name);
	if (remote !== undefined) await must(run, repo.top, ["branch", "--no-track", name, remote]);
}

/** The branches here and those last seen on origin, by name, the latest commit first; at most `max`. */
export async function branchesOf(run: Run, repo: Repo, max: number): Promise<string[]> {
	const refs = ["refs/heads", "refs/remotes/origin"];
	const out = await must(run, repo.top, ["for-each-ref", "--sort=-committerdate", "--format=%(refname)", ...refs]);
	const names = out.split("\n").map((ref) => ref.replace(/^refs\/(heads|remotes\/origin)\//, ""));
	return [...new Set(names)].filter((name) => name !== "" && name !== "HEAD" && name.length <= 200).slice(0, max);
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
	/** Whether some of it was left out for its size. */
	readonly truncated: boolean;
};

/** How much of a patch travels to the page: enough for a real review, small enough not to stall it. */
export const PATCH_MAX = 400_000;
/** How much of it one file may take, so a lockfile leaves room for the files a person came to read. */
export const FILE_PATCH_MAX = 80_000;
/** How many files are listed. */
const CHANGED_FILES_MAX = 500;
/** How many new files are read whole; past it they are listed alone (a build's output nobody ignored). */
const NEW_FILES_MAX = 100;
/** How many lines of a new file are worth reading. */
const NEW_LINES_MAX = 5_000;

/** Git's plain diff, whatever the person set for their own terminal. */
const DIFF = ["git", "-c", "core.quotePath=false", "diff", "--no-ext-diff", "--no-color"];
const PREFIXES = ["--src-prefix=a/", "--dst-prefix=b/"];

/**
 * What the worktree changed since it left `base`: committed work and uncommitted edits, and the new files git's diff
 * leaves out until they are added. Read only; nothing here writes to the repository.
 */
export async function changesOf(run: Run, worktree: string, base: string): Promise<Changes> {
	const at = { cwd: worktree };
	const [head, fork, status] = await Promise.all([
		run(["git", "rev-parse", "--abbrev-ref", "HEAD"], at),
		// Against where the card began, not the base's tip: what others landed since is no change of this card's.
		run(["git", "merge-base", base, "HEAD"], at),
		run(["git", "status", "--porcelain", "-z", "--untracked-files=all"], at),
	]);
	const from = fork.code === 0 && fork.out.trim() !== "" ? fork.out.trim() : base;
	const [numstat, patch] = await Promise.all([
		run([...DIFF, "--numstat", "-z", from], at),
		run([...DIFF, ...PREFIXES, from], at),
	]);
	const codes = codesOf(status.out);
	const files: ChangeFile[] = countsOf(numstat.out).map((file) => ({ ...file, status: codes.get(file.path) ?? "  " }));
	const parts = patch.out.split(/^(?=diff --git )/m).filter((part) => part !== "");
	const fresh = [...codes].filter(([, code]) => code === "??").map(([path]) => path);
	for (let first = 0; first < fresh.length; first += 8) {
		const read = await Promise.all(
			fresh.slice(first, first + 8).map(async (path, index) => {
				const unread = { file: { path, additions: null, deletions: null, status: "??" }, part: "" };
				if (first + index >= NEW_FILES_MAX) return unread;
				// Compared with nothing it differs, so git ends with 1.
				const against = ["--no-index", "--", "/dev/null", path];
				const [count] = countsOf((await run([...DIFF, "--numstat", ...against], at)).out, "\n");
				if (count === undefined) return { ...unread, file: { ...unread.file, additions: 0, deletions: 0 } };
				const file = { ...count, path, status: "??" };
				if (count.additions === null || count.additions > NEW_LINES_MAX) return { file, part: "" };
				return { file, part: (await run([...DIFF, ...PREFIXES, ...against], at)).out };
			}),
		);
		for (const { file, part } of read) {
			files.push(file);
			if (part !== "") parts.push(part);
		}
	}
	files.sort((left, right) => left.path.localeCompare(right.path));
	let room = PATCH_MAX;
	let truncated = false;
	const kept: string[] = [];
	for (const part of parts) {
		const most = Math.min(FILE_PATCH_MAX, room);
		// Cut after a whole line: half of one would read as a change nobody made.
		const cut = part.length <= most ? part : part.slice(0, part.lastIndexOf("\n", most) + 1);
		if (cut.length < part.length) truncated = true;
		// A file whose hunks don't fit at all is only listed.
		if (cut.length < part.length && !cut.includes("\n@@")) continue;
		kept.push(cut);
		room -= cut.length;
	}
	if (files.length > CHANGED_FILES_MAX) truncated = true;
	return { branch: head.out.trim(), base, files: files.slice(0, CHANGED_FILES_MAX), patch: kept.join(""), truncated };
}

/** Each changed path's `git status --porcelain -z` code; a rename's older name, after it, is skipped. */
function codesOf(out: string): ReadonlyMap<string, string> {
	const codes = new Map<string, string>();
	const entries = out.split("\0");
	for (let at = 0; at < entries.length; at += 1) {
		const entry = entries[at]!;
		if (entry.length < 4) continue;
		const code = entry.slice(0, 2);
		codes.set(entry.slice(3), code);
		if (/[RC]/.test(code)) at += 1;
	}
	return codes;
}

/** The files of a `--numstat`, entries ended by `end`; a rename under its new name. */
function countsOf(out: string, end = "\0"): Omit<ChangeFile, "status">[] {
	const files: Omit<ChangeFile, "status">[] = [];
	const entries = out.split(end);
	for (let at = 0; at < entries.length; at += 1) {
		const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(entries[at]!);
		if (match === null) continue;
		const [, additions, deletions, name = ""] = match;
		// With `-z` a rename has no name of its own: the older and the newer one follow it.
		const path = name === "" ? (entries[at + 2] ?? "") : name;
		if (name === "") at += 2;
		files.push({
			path,
			additions: additions === "-" ? null : Number(additions),
			deletions: deletions === "-" ? null : Number(deletions),
		});
	}
	return files;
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
 * Lands a card's work on `base`, in the folder that has it checked out (the project's, or another worktree: moving the
 * ref under one would make its files look like edits) and through the ref when none has. Refuses before changing
 * anything it cannot finish: a merge or a rebase with the base checked out nowhere would leave the base unmoved after
 * touching the worktree, so it says so instead. Answers the commit the base now holds.
 */
export async function landCardWork(run: Run, repo: Repo, landing: Landing): Promise<{ landed: string }> {
	const baseCommit = await baseCommitOf(run, repo, landing.base);
	await git(run, repo.top, ["worktree", "prune"]);
	const home = (await listedWorktrees(run, repo)).find((each) => each.branch === landing.base)?.path;
	const overlap = `${home === undefined || home === repo.top ? "The project" : home} has edits that overlap this card.`;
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
		if (home !== undefined) {
			const merge = await run(["git", "merge", "--ff-only", "--quiet", landed], { cwd: home });
			if (merge.code !== 0) throw new Error(merge.err.trim() || overlap);
		} else {
			const update = await run(["git", "update-ref", `refs/heads/${landing.base}`, landed, baseCommit], {
				cwd: repo.top,
			});
			if (update.code !== 0) throw new Error(update.err.trim() || "Could not move the base branch.");
		}
		return { landed };
	}
	if (home === undefined) {
		throw new Error(
			`A ${landing.shape} landing needs ${landing.base} checked out in the project folder; commit nothing else there and land again, or land squashed.`,
		);
	}
	if (landing.shape === "merge") {
		const merge = await run(["git", "merge", "--no-ff", "--quiet", "-m", landing.message, landing.branch], {
			cwd: home,
		});
		if (merge.code !== 0) {
			await run(["git", "merge", "--abort"], { cwd: home });
			throw new Error(merge.err.trim() || "The card conflicts with the base; land it after fixing the conflict.");
		}
		const merged = await run(["git", "rev-parse", "HEAD"], { cwd: home });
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
	const merge = await run(["git", "merge", "--ff-only", "--quiet", landed], { cwd: home });
	if (merge.code !== 0) throw new Error(merge.err.trim() || overlap);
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

/** The host a remote's address names, for `https://`, `ssh://` and `git@host:path` alike; empty for a local path. */
export function hostOf(remote: string): string {
	const address = remote.trim();
	const url = /^[a-z][a-z+.-]*:\/\/(?:[^/@]*@)?([^/:]+)/i.exec(address)?.[1];
	return (url ?? /^(?:[^/@:]+@)?([^/:]+):(?!\/\/)/.exec(address)?.[1] ?? "").toLowerCase();
}

/**
 * Whose command line opens requests for `origin`: GitLab's when its host is named so, GitHub's when it is, or when `gh`
 * is signed in there (GitHub Enterprise); any other host is taken for a GitLab of one's own.
 */
async function forgeOf(run: Run, repo: Repo): Promise<"github" | "gitlab"> {
	const host = hostOf((await git(run, repo.top, ["remote", "get-url", "origin"])).out);
	if (host === "" || host.includes("github")) return "github";
	if (host.includes("gitlab")) return "gitlab";
	const known = await run(["gh", "auth", "status", "--hostname", host], { cwd: repo.top, timeout: 30_000 });
	return known.code === 0 ? "github" : "gitlab";
}

/** The first address in what `gh` or `glab` printed as JSON rows, under `key`; undefined for none or no JSON. */
function addressIn(answer: RunResult, key: string): string | undefined {
	if (answer.code !== 0) return undefined;
	try {
		const rows = JSON.parse(answer.out) as unknown;
		const found = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined)?.[key] : undefined;
		return typeof found === "string" && found !== "" ? found : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Opens a pull request for the card's branch with `gh`, or on GitLab a merge request with `glab`, answering its address.
 * Used instead of landing when the board or the person publishes that way: the branch is pushed and the base is left for
 * the review to merge. A branch whose request is open already (its card came back to work) keeps it, with the new commits.
 */
export async function openPullRequest(
	run: Run,
	repo: Repo,
	pr: { branch: string; base: string; title: string; body: string },
): Promise<string> {
	const pushed = await run(["git", "push", "--quiet", "-u", "origin", pr.branch], { cwd: repo.top, timeout: 120_000 });
	if (pushed.code !== 0) throw new Error(resultText(pushed) || `Could not push ${pr.branch}.`);
	const at = { cwd: repo.top, timeout: 120_000 };
	const gitlab = (await forgeOf(run, repo)) === "gitlab";
	const open = gitlab
		? addressIn(
				await run(
					["glab", "mr", "list", "--source-branch", pr.branch, "--target-branch", pr.base, "--output", "json"],
					at,
				),
				"web_url",
			)
		: addressIn(await run(["gh", "pr", "list", "--head", pr.branch, "--base", pr.base, "--json", "url"], at), "url");
	if (open !== undefined) return open;
	const created = await run(
		gitlab
			? [
					...["glab", "mr", "create", "--source-branch", pr.branch, "--target-branch", pr.base],
					...["--title", pr.title, "--description", pr.body, "--yes"],
				]
			: ["gh", "pr", "create", "--head", pr.branch, "--base", pr.base, "--title", pr.title, "--body", pr.body],
		at,
	);
	if (created.code === 127) {
		const [tool, what] = gitlab ? ["glab", "merge requests"] : ["gh", "pull requests"];
		throw new Error(
			`The branch was pushed, but opening ${what} needs \`${tool}\` installed and signed in on the board's machine.\n${resultText(created)}`,
		);
	}
	if (created.code !== 0) {
		// A request needs its target on the remote; a branch made here for other work is often not there yet.
		const target = await run(["git", "ls-remote", "--exit-code", "--heads", "origin", `refs/heads/${pr.base}`], at);
		if (target.code === 2) {
			throw new Error(`"${pr.base}", the branch this card goes to, is not on origin yet. Push it, then land again.`);
		}
		throw new Error(resultText(created) || "Could not open the pull request.");
	}
	const url = created.out
		.trim()
		.split("\n")
		.map((line) => line.trim())
		.reverse()
		.find((line) => line.startsWith("http"));
	if (url === undefined) throw new Error("The pull request opened, but its address was not printed.");
	return url;
}
