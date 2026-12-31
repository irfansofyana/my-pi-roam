## Unreleased

### Added

- **Start from branch**, optional, when a card is made or edited: the card starts from that branch in place of the
  board's, its changes are read against it, and it lands there; as a pull or merge request it targets that branch, so work
  on a feature branch comes back as a stacked request. The repository's branches are offered; one only on `origin` is
  fetched. Agents pass `base` to `create` and `edit`, unless the board lets agents land work. Stored cards go to version 6.
- What you write and have not sent stays on your device when you leave the board or load the page again: a comment, notes
  on lines, a new card. Escape no longer drops a note with words in it: it says to save or cancel.
- **Kanban** in the coding rail opens the board of the project you are in; in no project, the one you had open last.
- A board's settings open from its own gear, over the board. Its name opens a menu of the other boards.
- A project without a board is offered one where you look for it.
- Agents propose cards with `propose`: a person ticks the ones they want, in the chat or the Inbox, and only those are
  made, by them.
- Cards drag between columns. Dropping one with unlanded work on Done is refused with why.
- Backlog, stopped and failed cards start from their tile; a queued card can leave the queue; a failed landing can be
  tried again; a card links to its session and its pull request.
- A review is answered in its card's panel, by the same form the Inbox draws.
- A board's row in the Projects tree says how many cards need you, or how many run; its tooltip says why.
- A card has one box for words and files, as a chat's: **+**, paste (anywhere in the card) or drop, Enter sends. Files show
  in their comment, which may be files alone. It takes the place of the separate Files field; files already on a card stay
  listed. A card keeps up to 50 files instead of 10, and shows pictures up to 8 MiB.
- Agents open a card's files: `files` lists them, `file` shows a picture or reads text. A comment and a card's first
  message name them. Stored cards go to version 4.
- Changes are asked for in the comment box: for a card in Review it sits beside **Land it** and its button says **Request
  changes**, so files can go with it. Notes on lines that wait go with any comment.
- A note on changes can be on several lines: select the code, or drag over the line numbers. Notes can be edited, and are
  listed in the comment box they are sent from.
- A filter over the columns, and "Add a card" in Backlog that stays open for the next one.
- **How to land it**, beside every **Land it**: a pull request, the base only, or the base pushed, for this card alone. It
  starts at the board's setting. An agent always lands as the board is set.
- On GitLab, landing as a request opens a merge request with `glab`. A branch whose request is still open keeps it.
- **Back to Coding** in the Kanban app goes to your sessions.
- **Review the changes** opens a card's changes over the whole board: every file with line numbers and syntax colours, in
  one column or side by side, beside a list of the files. Notes written on lines are sent to the agent together, and a
  card in Review is landed from the same page.
- A card lists its changed files as it opens, and reads them again while its agent works. **Hide changes** folds them.
- The open card and the list of changed files are sized by dragging their borders; each device keeps its sizes.

- **Agents may land work**, a board setting, off by default. While it is off, `land` refuses every caller but a person, and
  the steward is not woken for work waiting to land; while on, an agent lands only a card in Review.

### Fixed

- Landing on a branch that is checked out in another worktree updates its files too, instead of leaving them behind.
- A session whose card was landed from the board, moved, archived or sent back to work kept saying "Needs you" in Threads,
  for a review that no longer waited. Its request is now taken back; older ones when their session next starts.
- A card's changes showed new files as binary, and counted what landed on the base since the card started as its own.
- A session opened from the Kanban app showed the Kanban app again. Sessions, cards and boards now open in the coding app,
  its rail beside them, instead of alone on the page.
- A card whose agent ended its turn, or whose run failed, without offering the card kept counting as at work until it went
  quiet. It now says so within seconds, is listed under what needs you, gives its place to the queue, and has
  **Continue**, which goes on in the same session. Stored cards go to version 5.
- A person's comment on a card in Review reached its agent, but left the card in Review while the agent worked. The card
  now goes back to In progress and the agent is told to offer it again; the review that waited asks nothing any more. The
  same goes for a card in Done whose pull request keeps its worktree.
- Changes made to a card at the same time erased each other: of ten comments sent at once, one was kept.
- An agent could move its own unlanded work to Done, past the review and **Agents may land work**.
- Cards started at the same time could pass the board's limit of agents at once.
- One card's setup, checks or landing held up every other card on every board.
- Archiving a card, or moving it to Backlog or Done, left its agent running and uncounted. It now stops, as with **Stop**.
- A review's answer could be lost when the server stopped, or a write failed, while it was carried out. A card whose agent
  can't be told what to change says so.
- Finishing or landing a card deleted what its agent committed while that ran. The worktree and branch now stay when they
  hold anything new, and the card says so.
- A push that hangs is given up after two minutes instead of holding the landing forever.
- Landing a card squashed keeps what landed on the base after the card started. It used to commit the card's own copy of
  the project, which undid that work. A card that conflicts with the base now stays in Review with the files named. This
  needs Git 2.38 or later on the board's machine.

### Changed

- The Kanban app is one page of every board, with the cards that need you and those at work. It takes the place of To do,
  Boards, Running, Inbox, Sessions and Orchestrator, which listed the same cards; their addresses still open it.
- A card's panel says what its agent is doing first, and its column is picked beside its number.
- The board's buttons and its open card's outline are neutral instead of blue, which is left for a working agent, links and
  focus. The app's chosen section is grey, as in the sidebar. Column names are smaller, a failure's reason is larger.
  Buttons and the panel's section names are as large as the text around them.
- The board, card panel, app and settings are redrawn. Every tile says in one coloured line what its card is doing, and
  the app's lists use the same words. The panel opens over the columns, beside them in a wide pane, and instead of them
  on a phone.
- A card's session in Threads shows the card's state, linked to the card, instead of repeating its title.
- Starting a stopped card again archives the session it had, once the new one has the work.
- An agent's assignment now tells it to report progress, commit, and call `ready` (or `finish`).

### Fixed

- A person's comment never reached the card's agent, and stopping a card left its agent running: the session refused both
  without a word.
- **Show changes** and landing from the board or the agent's `land` tool always failed on a real server.
- `land` ignored *Open a pull request* and merged into the base; opening one skipped the checks.
- A stopped card was called quiet after 15 minutes, which also woke the steward.
- Starting a stopped or failed card on a full board queued it where the queue never looked.
- Stopping a card while it was starting could be undone by the start.
- A comment written while a card failed, finished or landed could be lost.
- Side by side drew the plain patch as well; styles that named missing tokens drew nothing; the app's Inbox did not
  follow its cards.

## [0.8.0]

### Added

- Card-owned `finish` tool and board `finish` method: marks a card Done without code (research, questions answered).
- Finish is refused while the worktree has uncommitted changes or the branch has unlanded commits; the refusal
  becomes the card's problem and the card stays Working.
- On success, finish moves the session to the project folder, removes the worktree and branch, records the summary
  as a comment, and moves the card to Done.

## [0.7.0]

### Added

- Local landing on a Review `land` answer: builds a squash commit on the base branch, fast-forwards the project's checked-out base,
  moves the card session to the project folder, removes the worktree and branch when clean, and marks the card Done.
- Landing failures leave the card in Review with a problem showing the Git error.

## [0.6.0]

### Added (Phase 2A first slice)

- `kanban.review` request type and card-owned `ready` tool: an agent offers committed work for review with summary/tests.
- Review moves the card to Review, records a review row and shows a review form in Pi Inbox with Land / Request changes.
- Request changes returns the card to Working, adds the person's comment, and sends the requested changes to the card session.
- Local Git landing/cleanup is not yet implemented: a Land answer currently leaves the card in Review with a problem saying
  the work is preserved.

## [0.5.0]

### Added

- Board view route piece `card/<id>`: a card panel can be deep-linked and the URL updates when a card opens or closes.
- Threads session-row context extension point (`threads.session-context`) served by the Threads plugin.
- Kanban contributes a card link in Threads rows (`#N title · board`) for card sessions, opening the board with that
  card selected. Ordinary sessions and projects without a board render nothing.

## [0.4.0]

### Added

- Card-owned agent tools `progress` and `block` (server checks the caller session owns the card).

## [0.3.0]

### Added

- Start, stop and automatic queue: a Start moves an agent card to In progress and records a persisted start job;
  cards wait in Backlog (`autoStart`) when the board is full.
- Start engine stepping through branch/worktree, setup commands, project session creation and assignment delivery;
  failures leave the card with a Retry problem. Optional Git base branch/worktree folder/setup settings from 0.2.0
  are now used.
- Git helpers tested on a real temporary repository.

## [0.2.0]

### Added

- Board settings: base branch, worktree folder, setup commands, agents at once and pause, editable from the board's
  Settings face by an Editor.
- One board per project place; a second board there is refused.
- Cards carry worker kind, responsible person, session, branch/worktree/base fields, job, problem, progress and
  auto-start fields ready for the worktree lifecycle.
- Durable store with `boards` and `cards` tables (row revisions); the v0.1.0 prototype thing-value store is replaced.

### Changed

- Board writes go through the plugin's store instead of a single thing value.

## [0.1.0]

- First board slice: columns, cards with labels/dependencies/comments/archive, board page and agent tools.
