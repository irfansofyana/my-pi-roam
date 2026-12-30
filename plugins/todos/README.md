# Todos

A small checklist card in the chat for what the agent is doing: the agent breaks its work into short steps, and the card shows a loading circle where it is now and a check for each step done. A simplified Pi Roam take on [`irfansofyana/pi-setup`'s Todos extension](https://github.com/irfansofyana/pi-setup/tree/main/pi/extensions/todos) session plan.

## What it adds

- **A resting Todos card above the composer, in the conversation's dock** (a composer `below` part that portals itself there as the first row, so Invite and the subagents' bar stand above it). It reads the session's todo list thing (`todos.list`, written by `update_todos` and followed live) and the conversation's run state (`useSessionAgent`), so it shows at once, whatever way the call was made:
  - **Heading:** `Todos · 2/5 done` (+ `· 1 blocked` when any step is blocked; + `· agent idle` when a step is `in_progress` but the agent stopped — it never completes a step by itself).
  - **Every step in the list's own order**, in a body that shows about four rows and scrolls for the rest (so a long list stays small and the first and last steps are both reachable). It opens at the first blocked step, else the one in progress, else the next to do, and moves when that changes: completed steps with a check in the positive colour, blocked steps with `!` and their note (`Fix the tests · waiting on the API`), the step in progress with a loading circle and its `note` as an indented `Progress: …` line when it differs from the title, pending steps with a hollow circle.
  - **All done** starts folded to the heading with a check; pressing the heading collapses or opens the list (the choice is kept per conversation in a page slot; unfinished lists start open), and a quiet × clears the list for someone who may write the thing.
  - **Before the list arrives** while the agent works, one quiet line: `◌ Working…`.
  - Nothing shows at idle with no list for the current run.
- **The `update_todos` direct tool**: the agent sends the whole list each time — `steps: [{ text, status, note? }]` in order; statuses `pending`, `in_progress`, `blocked` (a `note` says what it waits for), `completed`. An empty list clears the card. It validates the list (non-blank text, at most one `in_progress`, a note on every `blocked` step) and refuses a write whose optional `expectedRevision` is stale; its answer names the list's revision. It writes the list into the session's list thing (`todos.list`, one per session, each conversation's list inside it, at most 20 conversations, least recently updated dropped), making the thing on the first call; the page follows that thing live. It works the same called directly or from a code-mode script (code mode's argument preview truncates long calls, so the state is not read from the call).
- **Switchable in Agent tools**: the tool is an `AgentTools` kind (`todos.tools`, `toolSwitches`), seeded in Pi and listed under Agent tools in Settings: a place can switch `update_todos` off (`switchesPage`). Off there, the tool and its prompt section are not given, and a call still checking is refused.
- **A tool card in the transcript**: `update_todos` calls read "Updated the todos (2/5 completed)" / "Completed the todos (5/5)" on the run's line, with a summary part ("Updated the todos 2 times") and no raw arguments code in the steps view.
- **A short prompt section** asks the agent to use it for work with 2 or more distinct steps: plan 3 to 6 short steps first, keep one `in_progress`, update the whole list as steps start and finish, add or cancel work as it changes, and skip it for quick answers.

## Compared with the pi-setup extension

Kept: the resting four-row budget, ordering (blocked, in progress, pending), `Progress:` note line, `· N blocked`, `· agent idle`, completed steps only in the count, explicit completion, one card per session.

Simplified for Pi Roam: the whole list is sent each time (`update_todos`), instead of the incremental session-plan actions with `PLAN-<n>` ids, revisions and `expectedRevision`; no `/todos` manual manager dialog, no project todos or files, no journaling entry of its own (the tool call in the transcript is the record). The card lives above the composer in the chat, not in the terminal widget dock.

## Files

| File | Role |
| --- | --- |
| `plugin.json`, `plugin.ts` | The manifest and name maker |
| `contract.ts` | The list kind (`todos.list`) with `TodoStep`, `TodoRecord`, `TodoListsState`, the tools kind (`todos.tools`, `toolSwitches`), ticks Read and Write |
| `server.ts` | `serveToolSwitches` for the tools kind; `thingServer` for the list kind: `thingValue`, `setTodos` with validation, `expectedRevision` and pruning |
| `todos.ts` | Pure: `todoCounts` for the heading |
| `worker.ts` | The `update_todos` direct tool (validated, gated by the tools kind's switch, finds or makes the session's list thing, calls `setTodos`) and the prompt section; `switchesTools` for the kind's own tools |
| `tool-card.ts` | The tool's card in the transcript: its words, description, summary and no raw input |
| `todos-card.tsx` | The card and its portal into the conversation's dock |
| `web.tsx` | The web facet: `composerPart({ slot: "below" })`, `toolCard`, `switchesPage` for the tools kind, the translations |
| `web-plugin.ts` | The page name maker (the `todos.collapsed` page slot) |
| `messages.ts`, `todos.module.css` | Texts and styles (Elanor tokens only) |
| `test/todos.test.ts` | Pure tests: counts, staleness, newest input |
| `test/server.test.ts` | `kindServer`: `setTodos` trims, validates, guards `expectedRevision`, clears; a viewer reads only |
| `test/worker.test.ts` | `testHarness`: the model plans with the direct tool, the prompt section arrives, invalid lists are refused, a code-mode script saves the same list |
| `test/todos-panel.test.tsx` | In a real browser: heading, rows and icons, `Progress:` line, `agent idle`, `from earlier`, all-done fold, clear, the step in sight |

## Development

```sh
cd ~/repos/my-pi-roam
npm run format
npm run check
npm test
```

Page tests run with `npm run test:page`; when `node_modules/@earendil-works/*` are symlinks into a Pi install, run Node with `--preserve-symlinks` so `@testing-library/dom` resolves from this repository.
