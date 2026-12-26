# Todos

A plugin for Pi Roam that puts a small checklist card in the chat for what the agent is doing: the agent breaks its work into short steps, and the card shows a loading circle where it is now and a check for each step done. A simplified Pi Roam take on the [pi-setup Todos extension](https://github.com/irfansofyana/pi-setup/tree/main/pi/extensions/todos) session plan.

## What it shows

A small resting panel above the composer, in the conversation's column:

```
✓ Todos · 2/5 completed · 1 blocked
! Fix the tests · waiting on the API
◐ Update the card
…  Progress: Tightening the layout
○ Write docs
```

- **Heading:** `Todos · completed/total completed`; `· N blocked` when a step is blocked; `· agent idle` when a step is `in_progress` after the run ended (completion is explicit and never inferred).
- **At most three rows under the heading**: blocked steps first (with their note), then the step in progress (a loading circle; its `note` shows as an indented `Progress: …` line when it differs from the title and is the first row), then the steps to come (a hollow circle). Completed steps appear only in the count.
- **All done** folds to the heading with a check. Press the heading to collapse or open the rows while there are rows.
- **Before the list arrives** while the agent works, one line: `Working…`.

## How it works

- The agent calls the direct tool `update_todos` with the whole list each time: `steps: [{ text, status, note? }]`, statuses `pending`, `in_progress`, `blocked` (note required) and `completed`. It validates the list (non-blank text, at most one `in_progress`, a note on every `blocked` step) and refuses a write whose optional `expectedRevision` is stale; its answer names the revision. It writes the list into the session's list thing (`todos.list`: one thing per session, each conversation's list in its `lists` state, at most 20 conversations), making it on the first call; the card follows that thing live. It works the same called directly or from a code-mode script (code mode's preview truncates long call arguments, so the list is not read from the call).
  - An empty list clears the card (the card's quiet × does too, for someone who may write the thing); a list from before the newest input stays marked `from earlier` until the agent sets another one.
  - The tool is an Agent tools kind (`todos.tools`, seeded in Pi, its one switch in Settings): a place can switch it off, and then the tool and its prompt section are not given. Its calls read as "Updated the todos (2/5 completed)" in the transcript, with no raw arguments in the steps view.
- A short prompt section asks the agent to plan 3 to 6 short steps before multi-step work, keep one step `in_progress`, update the whole list as steps start and finish, add or drop steps as the work changes, and skip it for quick answers.
- The card reads the session's list thing live (`useThings` + `useThing(TodoListKind, …, ["lists"])`), the conversation's busy state from its agent thing (`useSessionAgent`), and portals itself into the conversation's column right after the transcript, above the dock and composer (`createPortal`; a marker in the composer's `below` slot finds the transcript section; if the page has no transcript yet, the card stands in the `below` slot).

## Simplified from the pi-setup extension

Kept: the four-row resting budget, priority order (blocked, in progress, pending), the `Progress:` note line, `· N blocked`, `· agent idle`, completed steps only in the count, explicit completion, live update as the agent works.

Left out: the incremental session-plan actions (`create` / `update` / `append` / `delete` / `reorder`, `PLAN-<n>` ids, `expectedRevision`), the `/todos` manual manager dialog and collapse command, project todos and their files, and the extension's own journal entries (here the tool call in the transcript is the record).

## Files

See `plugins/todos/README.md`. The kind is `plugins/todos/contract.ts` and `server.ts`; the card is `plugins/todos/todos-card.tsx`; the tool and prompt section are in `plugins/todos/worker.ts`.
