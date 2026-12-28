# Kanban gaps against Kanbanestrator

What `mitsuhiko/pi-kanban-orchestrator` (Kanbanestrator, 0.5.0) designs, what `plugins/kanban` (ours, 0.8.0) already does, and the order to close the rest. Their design doc is the yardstick; our behaviour doc is `kanban.md`, our build plan `kanban-plan.md`.

**Read this first:** ours is not a prototype of theirs. The hard half, a card's whole life across git, a session and a review, is built and green. What is missing is everything that makes a board pleasant to live in: the surfaces, the attention routing, and the proof that an agent that stops is noticed.

## The matrix

| Area | Theirs | Ours | Gap |
|---|---|---|---|
| Stages and columns | 4 fixed stages; columns are statuses with an order and a colour; editable later | 4 stages with statuses in the board row (`contract.ts` `Status`, `rules.ts` `stageOf`); settings screen has the list | **Editable columns are not in the settings UI.** Adding one means editing `config`/`statuses` through a form that does not exist |
| Cards | numbered, title, description, labels, `blockedBy`, `responsible`, `worker`, `createdFrom`, session/branch/worktree/base, history | numbered, title, description, labels, `blockedBy`, `worker`, session/branch/worktree/baseCommit, comments, archive, `progress`, `problem` | **No `responsible`, no `createdFrom`, no per-card history.** Blocked-by cycles: refused (`rules.ts`), same as theirs |
| Starting a card | persisted job, steps each check what exists, one card one session | same shape: `queued → worktree → setup → session → assigning`, `advanceStart` in `engine.ts` | nothing structural; **no "keep/discard" flow on a refused cleanup** |
| Running together | comments reach the agent's next step; attachments; notes vs sends; the agent's own comments not echoed | thread on the card; review changes reach the session once | **A person's comment does not reach the agent**, and there is no attachments path at all |
| Stalled cards | reminder once, then Stalled; failed and stopped surfaced; subagents not counted | none | **The whole detection is missing.** A card can look busy forever |
| Review and landing | settings per board (shape, publish, checks, agents-may-land, archive-after), queue per repository, 8 steps | local squash only, no queue, no checks, no publish modes (`engine.ts` `land`) | **Landing settings, checks, push and PR modes, `land` tool** |
| One answer | the same answer from Board, Inbox or To do; withdraw when the card moves | Inbox form answers; the card moving does not settle the request | **Settling on move/archive, and a board-side answer** |
| To do | computed across boards: requests to you, your failed or stalled cards, failed landings, cards assigned to you | none | **Missing, and it is the cheapest big win** |
| The app | sidebar with To do / Projects with counts / Sessions, Home tile, phone layout | the board is a thing page inside Coding; no counts, no app, no tile | **Missing** |
| Changes | side-by-side diff, file tree, line comments, `note` tool, push/PR badges | none | **Missing** |
| Orchestrator | a card whose agent works through other cards | none | **Missing** |
| Capture | one key from anywhere, first line as the title, screenshot paste | the card form | **No global capture** |
| Recovery | unfinished jobs resume, orphan worktrees listed, base-moved detection | start/finish jobs resume; landing records the commit | **Orphan worktrees are invisible** |

## Order to close them

1. **Quiet cards** (their §7, adjusted). Highest value per line, and the only honest form of stalled this platform allows: a Working card whose `progress` has not moved for N minutes shows "quiet since 14:05" with Nudge and Stop. Server-visible, no new hook needed.
2. **To do** (their §8) — **on the board and in its own app, shipped**. The strip above the columns lists failed cards, quiet cards and cards waiting to be landed, computed from the board's own hold, each chip opening its card. The app lists every board by place with failed/quiet/to-review counts (`todo.tsx`, `KanbanApp`). Still open: reviews addressed to me and cards whose worker is me, and ordering boards by how much they need.
3. **Comments reach the agent + answer across surfaces** (their §7) — **sending and settling shipped**: a person's comment on a started card goes to its session as one input (`kanban:comment:<id>`, `whenBusy: followUp`), stored first so a refused send loses nothing; and a review row is settled — removed without asking — as soon as the card leaves Review by moving, archiving or a second answer. Still open: a "note for people only" toggle.
4. **Capture** (their §8.1) — **empty board done**: one field, first line the title, Enter adds it and opens the card. Still open: the same field from anywhere in the app on a key, with a pasted screenshot.
5. **Landing settings and modes** (their §10) — **shipped for shape, checks and publish**: `landCardWork` in `git.ts` lands squashed, merged or rebased against real repositories (`test/git.test.ts`), `runChecks` stops a landing at the first failing command, and the base is kept local or pushed; the settings screen edits all three, and the boards table evolved to `config` v2 with `ConfigV1` frozen. Pull-request publishing is in: answering land with *Open a pull request* pushes the branch and opens the PR with `gh` (`openPullRequest` in `git.ts`, pinned against a stand-in `gh` and a real bare remote), and the card goes to Done with the address. The agent's `land` tool is in too.
6. **Changes** (their §5 of the review flow). **Started:** `changesOf` in `git.ts` reads a card's worktree against its base — committed work, uncommitted edits and untracked files, per-file counts and a patch bounded at 200 KB — pinned by a real temporary repository in `test/git.test.ts`. The board's `changes` method now reads it over the project's machine (`server.ts`), and the card panel draws it: **Show changes**, files with counts, the picked file's patch (`board-view.tsx` `ChangesSection`), pinned by a page test. Line notes are in too: a note per patch line, listed, carried into the comment (`board-view.tsx`), pinned by the page test, and the card's agent has the same tool (`note`, pinned by `worker.test.ts`). A side-by-side view is in (a switch beside the patch, pinned by the page test).
7. **Attachments** (their §7): board-owned files, pasted and dropped, images inline, 100 MB. Needs an HTTP route and a store of its own.
8. **The app and the Home tile** (their §8): sidebar with counts, overview, phone layout.
9. **The orchestrator** (their §9/§11) — **shipped as a board steward**: one session per board, woken at most every five minutes when cards fail, go quiet or wait to land, told what to do with each (`stewardBrief` in `rules.ts`, pinned by `test/steward.test.ts`) and holding the board's own tools — which now include `start` and `land`. Off by default; the board remembers its session and last waking (`boards` v3). Still open: a steward that also watches across boards, and its own settings for model and budget.
10. **Orphan worktree listing and keep/discard on cleanup** (their §14): small, do it with the landing work.

## The one platform question, after the spike

Stalled detection needs "a run just ended". Ours has no read of a session's run state. Spiked the three plausible doors:

- `SessionControl` offers `send`, `answer`, `stop` only. No state.
- The worker API exposes `RequestSettled` (per request) and `GenerationTask` (re-exported from `pi-durable`, a task a worker runs, not a hook), and nothing that fires at the end of a turn.
- So a plugin cannot see "the agent stopped" today, and `stalled` as their design defines it is not buildable without a new hook.

What is buildable now, honestly:

- **Quiet, not stalled.** A Working card whose `progress` has not moved for N minutes (default 15) shows "quiet since 14:05" with a Nudge and a Stop. It is what a person needs to notice; it does not claim the agent stopped, and it is right for long runs because progress is written by the agent itself.
- **Failed and stopped** will need the same signal, so they wait with it.

This is the one place where their design and ours diverge for a platform reason, not a choice. Worth asking Earendil for a worker run-end hook; until then, ship quiet.

## Decisions still open

- Attachments: their 100 MB per file, kept while the card lives. Ours would need an HTTP route of its own (`docs/kanban.md` has none), so it lands with the changes work or after it.
- Publish modes: local first (already built), then push, then PR. PR polling needs `gh` on the board's machine.
- Whether Stalled ships before the app or with it: this doc says before, because it is server work and the app is UI work.
