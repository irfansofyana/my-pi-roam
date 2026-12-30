# Kanban

Build plan, completed work and pending todos: [kanban-plan.md](kanban-plan.md). Current release: **v0.8.0**.

A Kanban board for a project, shared by people and agents. The plugin adds one thing kind, `kanban.board`: add a
board to a project from **+ New** (it is recommended first in a project). Its Settings face configures base branch,
worktree folder, setup commands, agents at once and pause (Editor only).

## Completed

### Board basics

- **Columns:** Backlog, In progress, Review and Done, each with a fixed stage (`backlog`, `working`, `review`,
  `done`) automation can depend on. Column names are only what people see.
- **Cards:** numbered (`#1`, `#2`, …), with title, description, labels, `blockedBy` dependencies, author/times,
  comments and an archive flag. Numbers are never reused.
- **Moving:** a card moves to the end of another column; it is refused past Backlog while any blocker is not Done.
  An agent can't move a card that was worked on to Done: that takes a landing, or `finish`. A person who takes a card out
  of work (to Backlog or Done) takes its agent off it, as **Stop** does.
- **Settling:** a review row goes when the card leaves Review — answered, moved or archived — so a request stops asking
  once the card no longer does.
- **Comments:** every card keeps who wrote each comment and when. A person's comment on a started card is
delivered to that card's agent as one input (the card keeps it even when the agent cannot be reached), so the doer
reads it at its next step. The box works as a chat's: Enter sends (the button on a touch screen), and files are picked
with **+**, pasted or dropped. They go with the comment, and its message tells the agent how to open them.
- **Archive:** hides a card, and stops its agent if one is on it; **Show archived** reveals it and restores it.
- **Access:** Read lets a Viewer see the board; Write creates, edits, moves, comments, archives and runs card
  lifecycle actions. Editors configure and make boards. One board per project place.
- **Capture:** one field, on an empty board and under Backlog's **Add a card**: the first line becomes the title and the
  rest the description, and Enter adds the card. **New card** opens the whole form.
- **Proposals:** cards an agent came up with itself arrive as a card in the chat and the Inbox (its `propose` tool), every
  one ticked. **Create** makes the ticked ones in Backlog, all or none, with your name on them; **None of these** makes
  none. Accepting the same proposal twice makes no card twice. The agent is told that you answered and reads the board.
  Cards you asked for it makes at once with `create`.
- **Tiles:** each card says one thing about itself, the loudest first (`lineOf` in `card-state.tsx`): failed, blocked,
  quiet, starting, queued, waiting for review, no agent, or its agent's last progress line. The panel and the app's lists
  use the same line. **Start** and **Retry** are on the tile.
- **Moving by hand:** drag a card to a column, or pick one in its panel's Column field. A card with unlanded work can't be
  dropped on Done; the Column field closes it without landing.
- **The panel:** a card opens at the `card/<id>` route, over the columns' end; beside them in a wide pane, and instead of
  them in a narrow one. Escape closes it. It holds the card's state, its review (answered there), its session's link,
  description, changes, files and comments.

## Day to day

1. In a project, **+ New → Kanban board** (one per project). In its settings, set the base branch, setup commands,
   checks, how many agents run at once, and whether landing stays local, is pushed or opens a pull request.
2. Write cards into Backlog. Use **Blocked by** where order matters.
3. **Start** a card. Its agent gets a branch, a worktree and a session; past the limit the card queues.
4. Watch the "needs you" line on the board, or **Kanban → To do** across boards. A comment on a started card reaches its
   agent.
5. When a card reaches Review, open it, **Show changes**, then **Land it** or **Request changes**.

### Agent lifecycle (Phase 1, partial)

- A started agent card creates a `card/<number>-<slug>` branch and a worktree under the configured worktree folder,
  runs setup commands, creates an ordinary card session in a `SessionWorkspace`, and sends the assignment to it.
- Start jobs are persisted step by step (`queued → worktree → setup → session → assigning`) so the engine can resume
  after restart. Capacity is bounded by `atOnce`, counted in the transaction
  that takes the place, so cards started together can't pass it; Backlog cards with `autoStart` queue in column/card order.
- **Restarts:** a card remembers the sessions it let go of (`oldSessions`). When a new session has taken the assignment,
  they are archived, so one card shows one open session; they stay readable under Archive. Stop alone archives nothing,
  and Retry keeps using the session a failed card still has.
- Worker tools for the card's own session: `progress`, `block`, `ready`, `finish`.
- `ready` checks ownership and Working stage, records summary/tests, raises `kanban.review`, and moves the card to
  Review. `finish` refuses uncommitted/unlanded work, then cleans the worktree/branch, records the summary and moves
  the card to Done.
- A card's session in Threads shows the card's state on its second line, linked to the card on its board.

### A board heals

- A board thing that outlives its stored row (a reset removes rows and keeps things) still shows its four columns, and
  the first card made on it gives it its row again — no board that can never hold a card.

### Where you find it

- **Home:** a **To do** tile beside Coding (`homePart`, slot `tile`), one press from the front page.
- **Coding rail → Kanban**, in the top actions, opens the app.
- **The app** (`?app=kanban.todo`): the same rows full width, by place.
- **Coding rail → Projects tree:** a board's row ends in how many cards need you (red when one failed), else how many run.
  The row shows while the rail's things switch, at its foot, is on content or all.
- **The board itself** is a thing in its project, so any list of the project's things shows it; **+ New** makes one.

### The app

- **A rail of sections:** **To do** (cards that need a person — a failure, an agent gone quiet, work to land — grouped
  by board, each linking to its card), **Boards** (every board with its counts), **Running** (cards an agent is on now,
  with their last progress line), **Inbox** (the board's open reviews, each drawn by the registered review form so it can
  be answered here), **Sessions** (running cards, each opening its session) and **Orchestrator** (whether a board keeps a
  steward, with the way to its settings). The address carries the section: nothing for To do, `~boards`, `~running`,
  `~inbox`, `~sessions`, `~orchestrator`.
- **Boards by place:** the plugin registers an app (`?app=kanban.todo`) listing every board the reader can reach, each
  row naming its place and what it needs (failed, quiet, to review), computed from that board's own cards, with a link
  to the board. A calm board says "Nothing needs you". Reviews addressed to the person stay in the Inbox.

### The steward

- **A board session of its own:** with the steward on, the board keeps one session that wakes when its cards need a
  person's judgement — a failure, an agent gone quiet, work waiting to land — and is told exactly which cards and what
  to do with them (`stewardBrief`), holding the board's tools (`cards`, `card`, `start`, `land`, `comment`, `move`,
  `ready`, `finish`). It wakes at most once every five minutes, so a stuck board cannot flood it. Off by default: an
  agent that can start and land cards should be a choice. The brief says what to do and never decides for a person.
- The steward's session, once made, is remembered on the board (`steward`), and its last waking (`stewardAt`), so a
  restart does not make a second one.

### Attachments

- **Files on a card:** they come with comments, through the one box for both; a paste anywhere in the card joins the
  comment being written. Bytes travel
  over the board's own methods in 256 KB base64 parts — nothing is signed, nothing is stored loose on disk: a file's
  details live in the store's `attachments` table and its parts in `attachment-parts`, so a backup carries them. A card
  keeps at most 50 files of up to 32 MiB, pictures up to 8 MiB shown inline; removing a file removes its parts.
- **Files on a comment:** a comment brings up to 10 (`Comment.files`, since store version 4) and shows them itself. A file
  goes up only when the comment is sent. Files put on a card before that are listed above the comments.
- **For agents:** `files` lists a card's files and `file` opens one: a picture as a picture (up to 20 MiB, by what it
  starts as, not its name), text as text (its first 50 KiB); other kinds are refused. A card's first message names the
  files it already has. Agents can't attach files themselves yet.

### Landing settings (partial)

- **Publish a pull request:** with publishing set to *Open a pull request*, answering a card's review with land
  pushes the card's branch and opens the PR with `gh` instead of moving the base; the card goes to Done with the
  address in its progress line. The branch and base are left to the review to merge.
- **Shape, checks and publish:** the board's settings choose how a card joins the base — one squashed commit (default),
  a merge commit, or its own commits rebased onto it — the checks run in the card's worktree before landing (the first
  that fails stops it with its output), and whether the base is left local or pushed. A push that fails leaves the card
  landed with the failure in its progress line rather than pretending the landing failed. Merge and rebase need the
  base checked out in the project folder; they refuse with that reason instead of half-landing. Store `boards` v2.
- **Agents may land work** (`agentsLand`, off by default): off, only a person lands and the server refuses `land` from
  anyone else; on, an agent may land a card that is in Review. Only a person may turn it on.
- Cards start, finish and land side by side, so a long setup or check holds up no other card. What changes a repository's
  branches and worktrees goes one at a time per repository, so two boards sharing one never land at once.

### Changes (partial)

- **A card's changes:** the card panel offers **Show changes**: the board reads the card's worktree against the base
  (committed work, uncommitted edits and untracked files), lists each file with its add/delete counts, and shows the
  picked file's patch. A **Side by side** switch lays the patch in two columns — removals left, additions right, context on both. The patch
travels cut at 200 KB; the file list stays whole. Line notes and the agent's `note`
  tool are still to come.

### Attention (partial)

- **To do, on the board:** above the columns, computed from the cards it already holds: failed cards, quiet cards and
  cards waiting to be landed, one chip per card, each opening that card. Nothing is stored, so an item leaves when its
  cause does.

- **Quiet cards:** a card in a Working column whose `progress` line has not moved for 15 minutes shows "Quiet since
  HH:MM" in its panel, so a card that stopped talking cannot look busy forever. `progressAt` is stamped by the agent's
  `progress` tool and by each lifecycle step; the card carries it since store version 2.

### Review, Inbox and landing (Phase 2A, partial)

- Pi Inbox shows `kanban.review` requests with a review form: **Land it** or **Request changes**.
- Request changes returns the card to Working, adds a person comment, and sends the text once to the same card
  session. When the session can't be reached, the card says so and can be started again.
- A review's row is removed only once its answer is on the card, so a server that stops in between carries it out later.
- **Land it** performs local squash landing: clean-worktree check, merges the card's branch with the base as it
  stands now into one squash commit (Git 2.38 or later; a conflict stops it and names the files), fast-forwards the
  project's checked-out base branch (or updates the base ref), moves the session to the project folder, removes the
  worktree and branch, records the landed commit and moves the card to Done.
- Landing errors keep the card in Review with the Git error stored as its problem.

## Known gaps

- A session whose run fails (no model chosen, a provider error) leaves its card looking busy until it goes quiet after
  15 minutes: a plugin can't read a session's run state yet.
- **Agents may land work** guards the board's own `land`. An agent with a shell on the machine can still run Git there.
- Moving a card to Done with the Column field, or archiving it, leaves its worktree and branch behind.
- With *Open a pull request*, a card is Done once its pull request opens, so cards it blocks may start before it is merged.

## Pending todos

### Phase 1 hardening

- Detect stalled/failed/stopped cards from session state, show the state and release working slots for queued cards.
- Archive cleanup: ask keep/discard when unlanded work exists, remove worktree/branch safely.
- Recover worktrees/branches with missing sessions and orphan worktrees; add engine tests for start/stop/queue edges.
- Personal-card/responsible UI polish, Threads **Open card** menu action and card-state words.

### Phase 2 remaining

- Cross-board **To do** view, standalone Kanban app and Home tile; list requests waiting for me, failed/stalled cards,
  failed landings and cards assigned to me.
- Landing settings and behavior: `checks`, landing shape (`squash`/`merge`/`rebase`), publish mode (`local`/push/PR),
  `archiveSessions`; run checks, retry base movement, refuse overlapping project-folder edits, `land` tool.
- Review polish: withdraw/settle on move/archive/decline/closed; consistent answer across Board/Inbox/To do; tests for
  `ready`, review answers, request-changes delivery, landing success/failure/conflict, and `finish` rules.
- **Phase 2B (not started):** changes diff page (uncommitted + branch, file tree, unified/side-by-side, large/binary
  handling), line/range comments and agent `note` tool, changed file/line counts, push and GitHub PR modes with PR
  polling.
- **Later phases:** Phase 3 persistent board orchestrator and runs; Phase 4 attachments/screenshots, configurable
  columns, keyboard/mobile polish, terminals before cleanup, export, backup notes.

## How it is built

The server facet serves `kanban.board` with `thingServer` over Durable tables (`boards`, `cards`, `reviews`).
Board settings/statuses live on the board row; cards are rows with a revision; one board per place. Every
change to a card goes through `changeCard` (`store.ts`): it is made on the card as it stands and made again when someone
else wrote the card meanwhile, so no write undoes another. A server engine polls persisted jobs (start/finish), follows
review request outcomes, and fills free slots from queued Backlog cards. Git runs on the project machine on the
project folder/worktree; worktrees are not a sandbox. The loop only launches a card's work, one piece per card at a time.

The reference `mitsuhiko/pi-kanban-orchestrator` was studied for product shape and constraints; its code is not
copied.
