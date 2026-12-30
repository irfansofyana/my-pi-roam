# Kanban gaps against Kanbanestrator

What `mitsuhiko/pi-kanban-orchestrator` (Kanbanestrator, 0.5.0) designs, what `plugins/kanban` (ours, 0.8.0) already does, and the order to close the rest. Their design doc is the yardstick; our behaviour doc is `kanban.md`, our build plan `kanban-plan.md`.

**Read this first:** ours is not a prototype of theirs. A card's whole life across git, a session and a review is built, and
so are most of the surfaces around it. The table lists what is still open; the list under it says how each part was closed.

## What is still open

| Area | Ours today | Gap |
|---|---|---|
| Stages and columns | 4 stages, one column each | Columns can't be added, renamed or reordered |
| Cards | everything a card needs to run, its comments and files | No history of what changed on a card |
| Running together | comments with files reach the agent | No "note for people only" |
| Review and landing | shape, checks, publish, agents may land, one at a time per repository | A card is Done when its pull request opens, not when it is merged |
| To do | the board's strip, and every board in the app | Reviews addressed to me, cards I am to do, boards ordered by need |
| Capture | on the board | Not from anywhere in the app |
| Recovery | jobs and review answers resume | Orphan worktrees are invisible; no keep/discard when a card with unlanded work is archived |

## Order to close them

1. **Quiet cards** (their §7, adjusted). Highest value per line: a Working card whose `progress` has not moved for N minutes shows "quiet since 14:05" with Nudge and Stop. Server-visible, no new hook needed.
2. **To do** (their §8) — **on the board and in its own app, shipped**. The strip above the columns lists failed cards, quiet cards and cards waiting to be landed, computed from the board's own hold, each chip opening its card. The app lists every board by place with failed/quiet/to-review counts (`app.tsx`, `KanbanApp`). Still open: reviews addressed to me and cards whose worker is me, and ordering boards by how much they need.
3. **Comments reach the agent + answer across surfaces** (their §7) — **sending and settling shipped**: a person's comment on a started card goes to its session as one input (`kanban:comment:<id>`, `whenBusy: followUp`), stored first so a refused send loses nothing; and a review row is settled — removed without asking — as soon as the card leaves Review by moving, archiving or a second answer. Still open: a "note for people only" toggle.
4. **Capture** (their §8.1) — **empty board done**: one field, first line the title, Enter adds it and opens the card. Still open: the same field from anywhere in the app on a key, with a pasted screenshot.
5. **Landing settings and modes** (their §10) — **shipped for shape, checks and publish**: `landCardWork` in `git.ts` lands squashed, merged or rebased against real repositories (`test/git.test.ts`), `runChecks` stops a landing at the first failing command, and the base is kept local or pushed; the settings screen edits all three, and the boards table evolved to `config` v2 with `ConfigV1` frozen. Pull-request publishing is in: answering land with *Open a pull request* pushes the branch and opens the PR with `gh` (`openPullRequest` in `git.ts`, pinned against a stand-in `gh` and a real bare remote), and the card goes to Done with the address. The agent's `land` tool is in too.
6. **Changes** (their §5 of the review flow) — **shipped**. `changesOf` in `git.ts` reads a card's worktree against where its branch left the base — committed work, uncommitted edits and new files, with counts and a bounded patch — pinned by a real temporary repository in `test/git.test.ts`. `changes.tsx` draws it: the files in the card's panel, and a page of its own with every file's diff, side by side when asked, notes on lines sent as one comment, and the review at its end; pinned by the page test. The card's agent has `note`, pinned by `worker.test.ts`. Notes can be on several lines, and are listed in the comment box they go from.
7. **Attachments** (their §7) — **shipped**: files on a card's comments, picked, pasted or dropped, pictures inline, and
   the agent's `files` and `file` tools. Up to 32 MiB each, in parts through the board's own methods, not an HTTP route.
8. **The app and the Home tile** (their §8) — **shipped**: `app.tsx`, `places.ts`, `home.tsx`, and counts in the Projects tree.
9. **The orchestrator** (their §9/§11) — **shipped as a board steward**: one session per board, woken at most every five minutes when cards fail, go quiet or wait to land, told what to do with each (`stewardBrief` in `rules.ts`, pinned by `test/steward.test.ts`) and holding the board's own tools — which now include `start` and `land`. Off by default; the board remembers its session and last waking (`boards` v3). Still open: a steward that also watches across boards, and its own settings for model and budget.
10. **Orphan worktree listing and keep/discard on cleanup** (their §14): small, do it with the landing work.

## Stopped agents, after a second look

An earlier spike concluded that a plugin can't see a run end, because `SessionControl` and the worker API say nothing of
it. The server can: `Things.factsOf` answers each session's `attention` (`working`, `none`, `failed`, `needs-you`), the
same that Threads draws. The engine reads it at every pass, so both signals are shipped:

- **Stopped:** the session is at rest, or its run failed, and the card was never offered. Shown within seconds.
- **Quiet:** the session says it works, but `progress` has not moved for 15 minutes. Right for a run that hangs.

## Decisions still open

- Pull requests: whether a card should wait in Review until its pull request is merged, which needs polling `gh`.
