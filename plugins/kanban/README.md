# Kanban

Kanban boards for a project, shared by people and agents: cards in columns, labels, dependencies and comments, with
agent tools and an agent worktree/session lifecycle.

A board is a thing you add to a project. It has four columns (Backlog, In progress, Review, Done); cards move between
them, wait for blockers, carry labels/comments, archive, start an agent in its own worktree/session, report progress
and blockers, offer work for review (`ready`), finish without code (`finish`), and land locally after a person
answers the review request in Pi Inbox.

Current status is **v0.8.0**: board basics, start/stop/queue lifecycle and partial review/Inbox/local landing. Still
pending: To do/Kanban app/Home tile, landing settings/checks/publish, archive cleanup, diff/line-comment surface,
attachments, orchestrator, and Phase 1 hardening. See [`docs/kanban.md`](../../docs/kanban.md) and
[`docs/kanban-plan.md`](../../docs/kanban-plan.md) for completed and pending todos.
