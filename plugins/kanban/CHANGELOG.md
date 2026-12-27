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
