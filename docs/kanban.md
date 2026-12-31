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
  once the card no longer does. The request itself is taken back by the session that made it (`offers-worker.ts`), so
  Threads stops saying "Needs you". One left open by an older version is taken back when its session next starts.
- **Comments:** every card keeps who wrote each comment and when. A person's comment on a started card is
delivered to that card's agent as one input (the card keeps it even when the agent cannot be reached), so the doer
reads it at its next step. On a card in Review, or in Done with its worktree still there (a pull request), it also puts
the card back in In progress: the review that waited goes, and the agent is told to call `ready` again. A comment the
agent can't be sent moves nothing. The box works as a chat's: Enter sends (the button on a touch screen), and files are picked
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
  stopped, quiet, starting, queued, waiting for review, no agent, or its agent's last progress line. The panel and the app's lists
  use the same line. **Start**, **Retry** and **Continue** are on the tile.
- **Moving by hand:** drag a card to a column, or pick one beside its number in its panel. A card with unlanded work can't be
  dropped on Done; picking Done in the panel closes it without landing.
- **The panel:** a card opens at the `card/<id>` route, beside the columns, which narrow to make room; over their end in
  half a window, and instead of them on a phone. Escape closes it. It holds the card's state, its review (answered there), its session's link,
  description, changes, files and comments. Drag its border to size it (arrow keys work too, a double press resets it);
  the width is kept per device.

## Day to day

1. In a project, **+ New → Kanban board** (one per project). In its settings, set the base branch, setup commands,
   checks, how many agents run at once, and whether landing stays local, is pushed or opens a pull request.
2. Write cards into Backlog. Use **Blocked by** where order matters, and **Start from branch** to go on from a feature
   branch (see "Stacked work").
3. **Start** a card. Its agent gets a branch, a worktree and a session; past the limit the card queues.
4. Watch the "needs you" line on the board, or **All boards** across them. A comment on a started card reaches its
   agent.
5. When a card reaches Review, open it and **Review the changes**. Choose how to land it and **Land it**, or write what to
   change and **Request changes**.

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

- **Coding rail → Kanban**, in the top actions, opens the board of the project you are in, from any of its sessions too. In
  no project it opens the board you had open last on this device. A project with no board opens the app, which offers to
  make one.
- **On a board:** its name opens a menu of the other boards and **All boards**; the gear opens its settings over it.
- **Home:** a **Kanban** tile beside Coding (`homePart`, slot `tile`) opens the app.
- **The app** (`?app=kanban.todo`): every board on one page.
- **Coding rail → Projects tree:** a board's row ends in how many cards need you (red when one failed), else how many run.
  The row shows while the rail's things switch, at its foot, is on content or all.
- **The board itself** is a thing in its project, so any list of the project's things shows it; **+ New** makes one.

### The app

- **One page, All boards:** each board you can reach with its place, how many cards need you and how many run, and those
  cards (a failure, an agent that stopped or went quiet, work to land, then agents at work; six at most), each opening on
  its board. Computed from the boards' own cards, nothing stored. A review is answered in its card's panel or Pi's Inbox.
- **Settings:** a board's gear opens them there, for who may configure it.
- **Projects without a board** are listed last, each with **Make a board**; the one you came from is first.
- **Back to Coding** goes to the sessions. A board and a card open in the coding app, with the sessions beside them.
- The addresses of the sections it had before (`~boards`, `~running`, `~inbox`, `~sessions`, `~orchestrator`) still open it.

### The steward

- **A board session of its own:** with the steward on, the board keeps one session that wakes when its cards need a
  person's judgement — a failure, an agent that stopped or went quiet, work waiting to land — and is told exactly which cards and what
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

- **Chosen per card:** the review form and the card panel's **Land it** both carry **How to land it**, starting at the
  board's setting (or "as the board is set" for someone who can't read its settings). The choice is that landing's alone,
  and only a person has it.
- **Publish a pull request:** landing as a pull request pushes the card's branch and opens the PR with `gh`, or on GitLab
  a merge request with `glab`, instead of moving the base. The host of `origin` decides: one named for GitHub or GitLab is
  that, any other is GitHub when `gh` is signed in there, else GitLab. A request already open for the branch is kept; the card goes to Done with the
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

### Stacked work

- A card may name the branch it starts from (`base`); left empty, it uses the board's base branch. Everything that asks
  for the base uses it: the card's branch and worktree, its changes, `finish`, and landing.
- **As a request:** landing as a pull or merge request targets that branch, so the result is stacked on the feature
  branch's own request. The feature branch has to be on `origin`; when it isn't, the card says to push it first.
- **Landed locally or pushed:** the work goes onto the feature branch, not the board's base. When that branch is checked
  out in a worktree, landing goes through there, so its files move with it.
- **Which branches:** the field offers those here and those last seen on `origin`, and takes any other name. A branch that
  is only on `origin` is made here when the card starts, or lands there, fetched first if need be. One that is already
  here is used as it stands, even when `origin` is ahead of it.
- **Changing it later:** allowed while the card has no job running. A started card keeps its branch, so only where its
  work goes changes, for example to `main` once the feature branch is merged and gone. A card's own branch is refused.
- **For agents:** `create` and `edit` take `base`. On a board where agents may land work, only a person picks it.

### Changes (partial)

- **What is read:** the card's worktree against where its branch left the base (committed work, uncommitted edits and new
  files), so what landed on the base since is not shown as the card's. The patch is bounded at 400 KB, 80 KB a file, and
  500 files; what does not fit is said to be left out. Binary files are listed only.
- **In the panel:** the changed files with their counts, read as the card opens and again while its agent works. **Hide
  changes** folds them.
- **The changes page** (`card/<id>/changes`), from **Review the changes** or a file: every file's diff in the board's whole
  width, with line numbers and syntax colours, in one column or **Side by side**, beside a file list whose border drags.
  Layout and width are kept per device. Escape goes back to the card, as it was left.
- **Notes:** as in a code review: select some code and **Add note**, drag over line numbers, or press one. A note names
  its lines, can be edited, and is listed in the comment box, where it leads back to its lines or is removed. Notes wait
  with the card, also after leaving the board or loading the page again on the same device, until **Send to the agent**
  puts them all in one comment. Escape leaves an empty note; one with words in it asks to be saved or cancelled. In Review they go
  from the box beside **Land it**; the bar leads there.
- **Landing from it:** a card in Review has its review, with **How to land it**, under its last file.

### Attention (partial)

- **To do, on the board:** above the columns, computed from the cards it already holds: failed, stopped and quiet cards and
  cards waiting to be landed, one chip per card, each opening that card. Nothing is stored, so an item leaves when its
  cause does.

- **Stopped agents:** the engine reads each working card's session (`Things.factsOf`) at every pass. A session at rest for
  10 seconds, or whose run failed, ended its turn without offering the card: `turnEnded` is written on the card (since store
  version 5), it stops holding one of the board's places, and **Continue** tells the same session to go on. It clears
  as soon as the session works again.

- **Quiet cards:** a card in a Working column whose `progress` line has not moved for 15 minutes shows "Quiet since
  HH:MM" in its panel, so a card that stopped talking cannot look busy forever. `progressAt` is stamped by the agent's
  `progress` tool and by each lifecycle step; the card carries it since store version 2.

### Review, Inbox and landing (Phase 2A, partial)

- Pi Inbox shows `kanban.review` requests with a review form: **Land it** or **Request changes**.
- On the board there is one box to write in. For a card in Review it sits beside **Land it**, in the card's panel and at the
  end of its changes, and its button says **Request changes**: what is sent, files too, is a comment that puts the card
  back in work. Notes on lines that were not sent yet go with it. The Inbox and the chat, which have no comment box, keep
  the form's own **Request changes**.
- Request changes returns the card to Working, adds a person comment, and sends the text once to the same card
  session. When the session can't be reached, the card says so and can be started again.
- A review's row is removed only once its answer is on the card, so a server that stops in between carries it out later.
- **Land it** performs local squash landing: clean-worktree check, merges the card's branch with the base as it
  stands now into one squash commit (Git 2.38 or later; a conflict stops it and names the files), fast-forwards the
  project's checked-out base branch (or updates the base ref), moves the session to the project folder, removes the
  worktree and branch, records the landed commit and moves the card to Done.
- Landing errors keep the card in Review with the Git error stored as its problem.

## Known gaps

- A message written to an agent in its session, not as a comment on the card, does not bring a card back from Review.
- An agent that ends its turn to wait for something it left running in the background shows as stopped until that wakes it.
- A stopped agent that goes on by itself or by a comment takes its place back at once, so a board can briefly run more
  agents than its limit.
- **Agents may land work** guards the board's own `land`. An agent with a shell on the machine can still run Git there.
- Moving a card to Done with the Column field, or archiving it, leaves its worktree and branch behind.
- With *Open a pull request*, a card is Done once its pull request opens, so cards it blocks may start before it is merged.

## Pending todos

### Phase 1 hardening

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
- **Phase 2B (partial):** the changes page is in; notes on a range of lines, and pull request polling, are not.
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
