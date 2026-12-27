# Kanban plan: agent worktrees → review / Inbox → orchestration

This is the build plan after the first board slice (`plugins/kanban/`, v0.1.0). The order is deliberate: get the
mechanical card → session → worktree lifecycle correct, then build the review surface people use, then let an
orchestrator drive the same cards safely.

## Goal

Run project work from a Kanban board where people and agents share the same cards:

- a card is the durable work item;
- a started card gets its own Pi Roam session and Git worktree;
- review and landing happen from the card and Pi's Inbox;
- nothing unlanded is destroyed without a person choosing to;
- an optional board orchestrator can plan and drive batches of cards through the same lifecycle.

## What already exists (v0.1.0)

In `plugins/kanban/`:

- `kanban.board` thing, one value per board (`kanban.state`);
- four fixed columns: Backlog, In progress, Review, Done;
- cards with number, title, description, labels, order, `blockedBy` dependencies, author, timestamps, comments and
  archive flag;
- methods: `create`, `edit`, `move`, `comment`, `archive`;
- rules: blank text refused, unique labels, same-board dependencies, cycle detection, blocked cards cannot move
  forward, comments keep author/time;
- page: columns, card tiles, new-card form, open-card panel, edit/comment/archive, read-only viewer;
- agent tools on `kanban.board`: `make`, `cards`, `card`, `create`, `edit`, `move`, `comment`;
- server, worker and page tests.

This slice does **not** start sessions, create worktrees, review changes, land work or run an orchestrator.

## Architecture decisions before Phase 1

### 1. Move board data to Durable tables (done in v0.2.0)

The thing-value store was right for one board page. Lifecycle work needs:

- queries across boards: queue, active sessions, jobs to resume, cards needing a person;
- independent writes from page, worker tools and the server engine without replacing all cards;
- persisted job steps and recovery after restart.

Implemented in v0.2.0:

- `boards`: board id, workspace, owner, config (base, worktrees, setup, atOnce, paused), statuses, numbering;
- `cards`: board/card key, rev, session and status query columns, full card body (worker kind, responsible, session,
  branch/worktree/base, job, problem, progress, autoStart, comments);
- entries stay in the card body for now; a separate `entries` table comes with review/line comments if needed;
- store methods: board/card queries, add/put/remove, one-board-per-place check.

v0.1.0 was the just-created prototype and no board rows existed when the store moved; v0.2.0 starts the tables fresh
and leaves any old `kanban.state` value untouched. If a v0.1 board is ever found, add a copy migration before
removing the value.

### 2. Make the board belong to a project place

For the lifecycle the board needs a repository location and a place to create sessions below. Plan:

- a board lives in a project workspace and uses that workspace's Session defaults for its machine and folder;
- enforce one board per project workspace in Phase 1 (a second board is refused with a clear message);
- a board outside a project can still show cards, but starting an agent card is refused until it has a project
  folder and Git repository;
- cards copy `responsible` from the maker (agent-made cards inherit their own card's responsible person or the
  orchestrator's responsible person later);
- card sessions are ordinary sessions below the board's project workspace, so they appear in Coding as usual.

### 3. Keep server truth in durable fields, derive the rest

Store facts on rows; derive badges in UI/rules:

- stored: column status, worktree/branch/session ids, job step, problem text, autoStart, progress line, responsible,
  worker kind, landed commit;
- derived: stage from column, blocked (blocker not Done), needs-you (open request on card), queue position, run
  state from the session, stalled, cleanup failure.

### 4. One server engine per Pi

A server facet task reconciles unfinished work and queue state:

- jobs record what step was intended before doing it, so a restart continues at the first step whose result is
  missing;
- one landing/start action at a time for a card; one landing at a time per repository (Phase 2);
- job cancellations happen between safe steps; no in-memory-only queue;
- timers/loops use the server runtime's lifecycle and stop cleanly when the facet unloads;
- no agent selects a machine/folder/model outside what the board's project and board settings allow.

### 5. Threads integration without a hard dependency

Card sessions stay ordinary `SessionWorkspace`s, so Threads already lists them as normal sessions. The
integration only gives them context and a way back to the board:

- **Relationship stays in Kanban.** The card row keeps `session` (and `card`/`board` are known); Kanban exposes
  a small read side — a `CardSessions` Selection or remote query of card session → `{ board, card, number, title,
  status, role }` — instead of Threads reading Kanban tables or importing its private files.
- **Threads stays optional.** Threads gets a small row-context contribution point (a registry/token it owns, or
  a row-context slot) that Kanban contributes to when both plugins are on. Threads never requires Kanban, and
  Kanban never requires Threads. If Kanban is off or a session is not a card session, the contribution renders
  nothing. Use the package contracts (`./kanban/contract`, `./threads/contract`) and registries, never a path
  into the other plugin's folder.
- **Card row context.** A card session's Threads row shows a compact card link, e.g. `#12 · Sprint` (board name),
  with its card state word where useful (`Review`, `Blocked`, `Stalled`). Clicking/menu **Open card** opens the
  board with that card's panel selected; an orchestrator session later shows `Orchestrator · Sprint` with
  **Open board**. A card session moved to the project folder after landing still links to its Done card.
- **Normal groups and filing stay.** Card sessions use the usual Open / Working / Snoozed / Settled / Pinned /
  Archived groups, Snooze/Settle/Reopen keep working, and Working/Needs you still come from session state and
  requests. We do not hide card sessions from Threads or invent a second session list.
- **Board can open a card from its address.** The board view gains a card segment/piece in its route so Threads
  can deep-link a card (`Open card` / `Open board`) using normal links. That route does not depend on Threads.
- **No per-row reads of the board.** Threads' rows are many; read card context through one selected/batched list
  (`CardSessions`/map) rather than following a board thing per row, so 200 cards do not cost 200 holds.
- **Tests.** With Kanban and Threads loaded, a card session's row shows its card and opens the right card; a
  non-card session and Kanban-off render nothing extra; filing actions, phone layout, group changes and session
  renames keep working.

## Phase 1 — Agent worktree lifecycle

### Progress (v0.8.0)

Completed:

- [x] Durable board/card store and one-board-per-place rule (v0.2.0)
- [x] Board settings contract, server `configure`, Settings face UI, editor-only permission and tests
- [x] Card fields for worker/responsible/session/worktree/job/problem/progress/autoStart
- [x] Start/stop/queue engine, Git worktree + session + assignment, persisted step recovery (smoke test on a real temp Git repo creates the worktree and session)
- [x] Card lifecycle worker tools `progress`, `block`, `ready`, `finish`
- [x] Threads card row context link and board card route (`card/<id>`)

Pending:

- [ ] Stalled/failed/stopped detection from session state, visible status, and releasing a working slot for queued cards
- [ ] Stop during an in-flight start job race handling
- [ ] Archive cleanup: stop session, keep/discard choice for unlanded work, remove worktree/branch safely
- [ ] Recovery checks for worktree/branch present with missing session or orphaned worktrees
- [ ] Personal-card / responsible UI and assignment polish
- [ ] Threads row-menu **Open card** action and status words (`Stalled`, `Review waiting`, etc.)
- [ ] Configurable columns (moved to Phase 4)
- [ ] Automated tests for start/stop/queue edge cases beyond the smoke test

### User-facing behaviour

Board settings (thing Settings face):

- **Base branch** — empty means the repository's default branch;
- **Worktree folder** — default `.worktrees`, relative to the repository or absolute;
- **Setup commands** — run in a new worktree before its agent starts;
- **Agents at once** — default 3, range 1–50;
- **Paused** — nothing new starts and working agents are stopped;
- fields for checks/landing can be shown disabled or added in Phase 2.

Card actions and fields:

- New card can choose **Agent works on it** or **I'll work on it** (personal card);
- agent cards can **Start**, **Stop**, **Retry**, **Archive**; personal cards have no session/worktree;
- when Start is pressed:
  - if blocked, paused or at capacity, card is queued (`autoStart` / queued badge);
  - otherwise a start job is recorded and the card moves to a working-stage column;
- while working, card shows the session link, progress line, run/failed/stopped/stalled state and any problem;
- when a card is archived before landing:
  - its agent is stopped and the worktree/branch are handled safely;
  - if unlanded commits or changes exist, a person chooses **keep branch** or **discard** — agents cannot discard;
  - otherwise remove worktree then branch;
- **Stop** stops the card's agent without failing the card; a person can retry/requeue.

### Start job steps

The start job is idempotent and writes a step before doing it:

1. **Claim** — atomically move Backlog → working-stage column and record the job;
2. **Names** — short stable card suffix, branch `card/<short>-<slug>`, worktree path
   `<worktrees>/<short>-<slug>`;
3. **Worktree** — resolve Git repository and base branch; create branch/worktree; add worktrees folder to
   `.git/info/exclude`; default worktree location inside project;
4. **Setup** — run board setup commands in the worktree with output/time bounds;
5. **Session** — create a `pi.sessions` session below the project workspace with location = worktree folder and
   the project's session defaults/model; title `#N <card title>`; remember its id on the card;
6. **Assign** — send the assignment to the session with a stable request id so a retry delivers once. Assignment
   contains: card number/title/description, comments so far, what blocking cards landed, setup/check context, and
   the tools to report progress/block/ready/finish/land as they arrive in later phases;
7. **Running** — mark the job done; the agent works.

If any step fails, the card stays in its column with the failed step, problem text and Retry. It does not silently
return to Backlog because some artifacts may already exist.

### Queue, capacity and pause

- At most `atOnce` started agent cards occupy working slots; personal cards do not count.
- A card waiting for a person, blocked on another card, stopped or failed releases its slot so the next queued card
  can take it (matching the reference's intent).
- Cards queued from Backlog start in column order, then card order, whenever room exists, the board is not paused,
  and blockers are Done.
- A dependency is met only when its card is in a Done-stage column.
- Pausing refuses new starts and stops running agents; a person can explicitly start again after unpausing.
- A stalled/failed/stopped card is surfaced, not retried in a loop.

### Agent tools in Phase 1

Board kind tools (available to sessions that hold the board):

- existing `cards`, `card`, `create`, `edit`, `move`, `comment`;
- `make` remains the way an agent makes a board in its place (only where a project/session defaults exist for
  lifecycle work).

Card-session tools (server checks the caller's session is that card's session):

- `progress` — one short line shown on the card;
- `block` — add a dependency and stop until it is Done;
- `start` / `stop` maybe exposed to people only; agents cannot choose a machine/folder/model.

`ready`, `finish`, `land` and review requests arrive in Phase 2. Phase 1's prompt section in the card session tells
the agent what card it works on, its worktree branch, and how to report progress.

### Threads integration in Phase 1

The card-session relationship and the board card route are created here, so Threads can link to it from day one:

- Kanban records the card's session on the card and serves the `CardSessions` read used by Threads;
- board route supports opening with a card selected (`Open card`);
- Threads row-context contribution shows the card badge/link and adds **Open card** to the row menu;
- a viewer with board access but not session access sees the badge only as far as the session row is visible
  to them (normal Threads/session privacy rules unchanged); no card title leaks through a row they cannot read;
- when a session is archived/restored or its card is archived, the row says so without a dead link.

### Safety and recovery

- Git runs on the project machine without a shell for structured commands, with no prompts/locks/pager and
  bounded output/time; setup commands are explicit board settings and treated as trusted project configuration.
- Never run `git worktree remove --force`; if dirty/untracked/ignored files remain, show them and let a person
  decide keep/commit/discard.
- Worktrees are not a sandbox — document this in the UI/settings note.
- On server start and before each job step, compare card state with Git and sessions:
  - unfinished start continues at the first missing result;
  - branch/worktree present but session missing → recreate session;
  - worktree gone but branch exists → offer recreate;
  - both gone → Working with problem, no automatic destructive action;
  - unknown folder under the worktree root → list in board settings, never delete.
- Machine offline: show as waiting; do not fail the card permanently.

### Test plan for Phase 1

- server tests with real temporary Git repositories:
  - start creates branch/worktree/session and sends assignment once;
  - idempotent retry after failure at each step;
  - restart with unfinished job resumes;
  - capacity, queue order, blocked dependencies, pause;
  - stop/archive keep branch when needed and refuse silent discard;
  - permissions: viewer read-only, participant creates/moves, editor starts/archives/settings, agents cannot
    change settings or discard work;
- worker tests with faux model: card session sees assignment and can call progress/block; tools are refused when
  called by another session;
- page tests: settings form, queue/slot indicators, start/stop/retry controls, problem badges, archive choice;
- Threads integration tests: card session row badge and `Open card`; non-card session unchanged; Kanban off or
  Threads off loads without error; card route opens the panel;
- CLI/check: `npm run format && npm run check && npm test && npm run test:page`.

## Phase 2 — Review / Inbox and landing

Split into 2A (review request + local landing) and 2B (changes view + line comments + remote publishing).

### Phase 2A — Review request, Inbox, To do, local landing

#### Progress (v0.8.0)

Completed:

- [x] `kanban.review` request type raised by the card's own agent through `ready` (summary + tests)
- [x] `ready` ownership/stage checks; moves card to Review; records summary/tests review row and comment
- [x] Review form in Pi Inbox with **Land it** / **Request changes**
- [x] Request-changes flow: card returns to Working, comment added, text sent to the same card session
- [x] `finish` tool: Done without code, refuses uncommitted changes/unlanded commits, cleans worktree/branch and records summary
- [x] Local squash landing: clean-worktree check, commit-tree squash, fast-forward project base or update ref, move session to project folder, remove worktree/branch, mark Done, record landed commit
- [x] Landing failure keeps the card in Review with the Git error as its problem

Pending:

- [ ] Cross-board **To do** view, standalone Kanban app, and **Home tile**
- [ ] Inbox/To do list of requests waiting for me, failed/stalled cards, failed landings and assigned cards
- [ ] Landing settings: `checks`, landing shape (`squash`/`merge`/`rebase`), publish mode (`local`/push/PR), `agentsLand`, `archiveSessions`
- [ ] Run configured checks before landing; conflicts/base-moved retries up to 3 times; refuse project-folder overlap with file names
- [ ] `agentsLand` + agent `land` tool for boards that allow it
- [ ] Archive cleanup with keep/discard choice and safe worktree/branch removal
- [ ] Review request withdraw/settle/decline/closed polish and one-decision consistency across Board/To do/Inbox
- [ ] Threads linked state words (`Review waiting`, `Needs you`) and **Open card** menu action
- [ ] Tests for `ready`, review form answers, request-changes delivery, landing success/failure/conflict/base-moved, finish rules

Request type:

- `kanban.review` raised by the card's session when its agent calls `ready`:
  - input: card id, board id, summary, tests/how verified, optional files later;
  - answers: `land` or `request-changes` with text;
  - answer does not wake the agent by itself; the server follows the outcome:
    - land → move card to Review and queue landing;
    - request-changes → move card to Working, send text to the same session, clear/withdraw the request;
- moving/archiving/answering the card withdraws or settles the request consistently;
- one answer on the Board, To do, or Inbox is the same decision.

Agent card tools added:

- `ready` — refused while the worktree has uncommitted changes; checks card is in Working and caller is its
  session; raises the review request; records summary/tests; moves to Review;
- `finish` — Done without code only when there is nothing unlanded;
- `land` — only if board setting allows agents to land; otherwise tell agent to use `ready`;
- `block` already exists;
- `checkReady` (or server rule) gives actionable refusal text.

To do / Inbox:

- Pi's Inbox shows review requests and ordinary questions through its existing request surface;
- a Kanban app/overview (Home tile + switch app) lists:
  - **To do**: requests waiting for me, failed/stalled cards, failed landings, cards assigned to me as worker;
  - **Boards**: every readable board, with running/needs-you counts;
  - linked sessions with no card remain in normal Coding;
- Threads card rows link to the same Inbox/card detail and show `Review waiting` / `Needs you` from card state
  when the session row is shown.
- “Open in session” opens the card's session; answering in place does not require opening the chat.

Landing (local first):

- board settings: base, worktree folder, setup, checks, shape (`squash` default, `merge`, `rebase`), publish (`local`
  first), `agentsLand` (default false), `archiveSessions` (default false), `atOnce`, paused;
- landing steps recorded as a persistent job:
  1. preconditions: clean worktree, card branch checked out;
  2. update: bring base into worktree; conflict → abort, move to Working, tell agent;
  3. checks: run configured commands; failure → move to Working with output;
  4. build landing commit (squash/merge/rebase) using the checked tree;
  5. re-look: branch/worktree still the checked clean state; otherwise restart at 1;
  6. publish local: update project's base with `git merge --ff-only`; if project folder has overlapping edits,
     refuse and name the files; if base moved meanwhile, retry from 2 up to 3 times;
  7. confirm base contains landed commit, record it;
  8. cleanup: wait for agent run end if needed, stop running terminals (when available), move card session to
     project folder, remove worktree then branch, optionally archive session;
- exactly one landing at a time per repository; card can be stopped before publish; failures show Retry and never
  make a landed card look unlanded.

### Phase 2B — Changes surface and line comments

Status: **not started** (pending).

- [ ] Card changes page: uncommitted + branch changes, file tree, side-by-side/unified diffs, lazy load large/binary
  files, syntax colors; after landing show what landed;
- [ ] line/range comments stored as notes on a card, visible in the card and grouped with the next request-changes or
  answer to the agent; agent can create a note with `note` (or `card` comment for summary);
- [ ] card summary shows changed file/line counts;
- [ ] agent tool descriptions mention the card's changes and screenshots when attached later;
- [ ] remote publish modes (push and GitHub PR via `gh`) after local landing is reliable and tested; PR cards stay in
  Review with a badge; polling checks merged/closed and triggers cleanup/return.

### Review test plan

- review request raised/answered/withdrawn from board, Inbox and To do;
- request-changes delivers once to the same session; land queues once;
- local squash landing in real repos: success, conflict, failed checks, base moved, dirty project overlap;
- cleanup moves session to project, removes worktree/branch only after landing/confirmed discard;
- restart at each landing step;
- page tests: review summary, Land/Request changes/Discuss, To do ordering, line comment drafting/view, mobile;
- worker tests: `ready` refusal on dirty worktree, allowed after commit/clean; `finish`/`land` rules.

## Phase 3 — Kanban orchestration

Only after Phase 2's manual loop is trustworthy.

- One long-lived **orchestrator session** per board, created on first instruction; stored on board row;
- editable **orchestrator instructions/guide** (people-only edit; treated like AGENTS.md);
- **runs**: title, goal, card ids, state active/done/stopped, started at, last notified card states;
- board engine notifies the orchestrator (throttled/batched) when cards are offered, ask, stall, fail or finish;
- orchestrator tools:
  - create cards (including dependencies), edit/comment/start/stop cards;
  - `run`, `send-back` (max 3 per agent per person turn to prevent loops), `answer`, `land-card` if allowed,
    `note` on changes;
  - board tools remain available to orchestrator session as its board's agent;
- UI:
  - orchestrator chat/pane beside the board;
  - run progress above columns; Stop run;
  - guide editor; people still see To do/Inbox and can intervene;
  - the orchestrator session's Threads row shows `Orchestrator · <board>` with **Open board**.
- safety:
  - orchestrator can only do what its board role allows; settings remain people-only;
  - agents cannot discard unlanded work;
  - every run ends cleanly on stopped session/board pause; no hidden retry loop;
  - orchestrator prompts include board state as context, not unvetted file contents.

Tests: faux model script drives run create→start→ready→answer→land; sends back cap; board pause/stop run; recovered
after restart; page shows orchestrator/run; permissions.

## Phase 4 — Optional polish after the core loop works

- attachments and screenshots (upload, paste, viewer, agent delivery with pictures and `attach`/`attachment` tools);
- configurable columns: add/rename/remove statuses per stage, Abandoned column;
- keyboard shortcuts and drag/drop polish, better mobile;
- stop terminals in worktree before removal; board export; backup note;
- pull requests/push mode if not done in 2B;
- screenshot markup, presence, stacked branches, custom landing scripts — keep out of scope unless a real need
  appears.

## What the user experiences after each phase

**After Phase 1:** add a board to a project; create an agent card; press Start; a branch/worktree and session appear;
the card shows progress; stop/retry/archive and queue limits work; in Threads the card session appears with its
`#N · Board` badge and **Open card**; no review/landing yet (cards can be moved manually, but unlanded work is
preserved safely).

**After Phase 2A:** agent calls Ready; card appears in Inbox/To do; person reviews summary or sends back; Land
merges locally, cleans worktree, moves session to project; failures show retry.

**After Phase 2B:** person can inspect exact diffs and comment on lines before Land/Request changes.

**After Phase 3:** person can ask the board orchestrator to work through a backlog; it creates cards, drives runs,
answers agents and asks the person only for decisions; the same board and Inbox remain available for manual work.

## Non-goals for this plan

- making worktrees a security sandbox;
- supporting a second board in one project before lifecycle hardening;
- PR automation before local landing works;
- agent access to board settings, machine/folder/model selection, or discarding work;
- automatic completion of an unfinished card when an agent stops;
- making Threads or Kanban require each other, or replacing Threads' session groups with a separate card list.
