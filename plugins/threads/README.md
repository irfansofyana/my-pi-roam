# Threads

A sidebar for Pi Roam's coding rail that groups sessions by what they need from you — **Needs you**, **Pinned**, **Working**, **Open**, **Snoozed**, **Settled** and **Archive** — modeled after T3 Code's sidebar.

> **Not Pi Roam's Inbox.** Pi Roam's own **Inbox** (the button in the rail's foot) lists **requests** waiting on your answer. This plugin's **Open** group is a different thing: the sessions you haven't settled yet. A session blocked on a request appears in both — as the request in Pi Roam's Inbox, and as its session under Needs you.

## What it adds

- **A Threads tab in the coding app's rail**, beside the built-in **Projects** tab. Threads is the triage list; Projects keeps the project tree, Pinned and every other section plugins contribute, with the chats in no project grouped under a **Recents** heading that folds. The tabs sit on a full-bleed divider with their labels at the rail's text inset, a 2px accent indicator under the active one (`--semantic-color-text-link`); both are 14px `ui-secondary` and 40px tall, the active tab weight 500 in primary text, the other secondary. Above the tabs, one row holds `+ New` and the app links (Automations, Artifacts, Kanban, any plugin's header section), as icons named by their tooltips on a desktop and as rows with their words on a phone; below it one Search field (the `CommandMenuButton`, ⌘K) serves both tabs, and the coding plugin's own Search row is not drawn.
- **Groups**, decided on the page from each session's row facts, the person's own marks, the clock and the person's open requests:
  - **Needs you**: sessions that failed or have an open request, first in the list.
  - **Pinned**: sessions you pinned (the coding app's own `pi.coding.pinned` mark), while not snoozed or settled.
  - **Working**: sessions whose agent is running, without an open request.
  - **Open**: the other sessions in play, finished or idle.
  - **Snoozed**: sessions put away until a time, or until you wake them.
  - **Settled**: sessions you are done with.
  - **Archive**: archived sessions below the root, folded by default; a press restores one and opens it (where its place gives Move). Shown only when there are some.
  - Every group with a count of zero is hidden; with nothing in play at all the list says so.
- **Folded projects say what goes on in them** on the Projects tab: `2 need you`, `1 failed` or `3 working`, the most pressing one (all of them in the tooltip).
- **Two-line session rows**: the coding app's own `RailRowView` (name and link) with, at the first line's end, a **status word** — `Wakes 9:00` / `Snoozed` (indefinitely), `Needs you` (an open request), `Failed`, `Done` — the **spinner mark** for a working session (no second word; the Working group says it), and `TimeAgo` for an idle one. The second line has:
  - the **machine** (`CloudIcon` and its name, only when it isn't This device) and the **project** name (its own folder's name outside a project);
  - **pull request links**: each `#<number>` and its state (`Open`, `Draft`, `Merged`, `Closed`), linking to GitHub.
- **Clearer status marks**: the web facet overrides the sessions plugin's `SessionMark` token: a 16px accent spinner arc (`--semantic-color-text-link`, stilled under reduced motion) while working, an 8px accent dot unread, an `ErrorIcon` failed (its reason in the name and tooltip), and the same empty 16px slot idle. The working spinner stands in the row's own end column (the coding row's end is hidden so the two-line row keeps one link); Threads adds no Working label in the meta line.
- **Quick actions** overlay the row's end under the pointer or keyboard focus: **Snooze** and **Settle**, or **Wake** / **Reopen** on parked sessions (hidden on touch devices, where the row menu carries them). The whole two-line row is the click target with its hover/selection fill across both lines; the meta line is smaller type than the name.
- **Per-person filing marks** (`threads.filed`, `threads.filed-at`, `threads.snoozed-until`, `threads.failed-before`): private to each person, kept by Pi's things layer, so groups follow you across devices and other people in a shared workspace never see them.
- **Row menu items** on every session row, in both tabs: **Snooze…** (a sheet: 30 minutes, 1 hour, tomorrow 9:00, next Monday 9:00, indefinitely; In 1–24 hours; In 1–14 days; custom date and time), **Wake** / **Reopen**, **Settle**. Pin / Unpin is the coding app's own, offered only while its Pinned section is mounted, so the Threads tab keeps that section mounted out of sight.
- **New** starts the start screen in the project of your last made session (falling back to the rail's root) when a session can start there; the add sheet otherwise.
- **Automatic return**: a snoozed session comes back to Open at its time (or early if it fails or asks you something since); a settled session comes back when it gets a new message.

## Pull requests

- A session gets a pull request when one of its agents runs `gh pr create|edit|merge|…` naming it (the URL printed by `create`/`edit`, or the URL typed after the command), or when a person sends its GitHub PR link in a message. A `gh pr list`/`status`/`search`/`api` beside it is ignored.
- The **worker** finds these from shell tool results and user messages and tells the server (`SessionPulls.found`), with the machine the conversation worked on; a command that can change state (`edit`, `ready`, `merge`, `close`, `reopen`) marks stored states due again.
- The **server** reads due pull requests with `gh pr view <url> --json title,state,isDraft` on that machine (`gh` must be signed in there), refreshing every 5 minutes while open or draft, hourly when closed, and never once merged. Refusals leave the row as it was and retry when due. Rows are forgotten when the session is removed.

## Behaviour

- A snoozed session wakes early if it fails or raises a request **after** it was snoozed; a failure or request already there when you snoozed it was put off with it. A finished answer alone never wakes it.
- An **indefinite** snooze never wakes by time: only by waking it yourself, or by failing or asking you something since.
- **Settle** isn't offered while a session works, and it clears the snooze and the pin. **Reopen** brings a settled session back to Open at once.
- Groups that can page (Open and the others) show **Load more** at the bottom while any list has more rows; the Archive group loads its own more.
- The chosen tab and each group's fold (including Archive) are kept per person on the device (page slots `threads.view`, `threads.fold`).

## Not here yet

- Waking a snooze when an [Automation](https://github.com/dbachelder/pi-roam-automation) wait ends (depends on that plugin; our own Automations plugin has no waits).

## Files

| File | Role |
| --- | --- |
| `plugin.json`, `plugin.ts`, `web-plugin.ts` | The manifest and the name makers |
| `contract.ts` | The four marks, the eight Selections, `Pull`, `SessionPulls` |
| `server.ts`, `pulls-server.ts` | `serveMarks`, `serveSelections`, the pull request store and `SessionPulls` (`gh pr view`, cleanup on `SessionRemoved`) |
| `worker.ts`, `pulls.ts` | The worker hooks finding pull requests in shell commands and messages; the pure parsing/due rules |
| `grouping.ts` | Pure grouping rules (`groupOf`, `grouped`, `nextWake`, `returnedAt`) |
| `filing.ts`, `presets.ts` | The mark writes and the snooze times (quick choices, spans, custom field, wake labels) |
| `asking.ts`, `snooze-sheet.tsx` | The snooze sheet's ask store and UI |
| `marks-held.ts` | Holds `MyMarks` for the rail's menu items |
| `use-waiting.ts`, `use-now.ts` | The person's open requests and the ticking clock |
| `actions.ts` | The row-menu items (`CodingRailActions`) |
| `session-row.tsx`, `pull-links.tsx` | The two-line row (status, machine · project, quick actions) and the pull request links and their refresh |
| `rail.tsx`, `recents.tsx`, `project-activity.tsx`, `threads.tsx`, `screen.ts`, `threads.module.css` | The rail replacement (tabs, New, Projects sections), the Threads tab, Archived and the sheet |
| `session-mark.tsx` | The `SessionMark` token replacement (spinner arc / dot / ErrorIcon / slot) |
| `web.tsx` | The web facet: replaces `RailView` and `SessionMark`, contributes the actions and texts |

## Development

```sh
cd ~/repos/my-pi-roam
npm run format
npm run check
npm test          # server/pure tests
npm run test:page # page tests, in a real Chromium
```

Tests: pure rules (`test/grouping.test.ts`, `filing.test.ts`, `pulls.test.ts`) and page tests in a real browser (`test/rail.test.tsx`: tabs, folding Open, two-line row, quick Snooze/Settle, Archived restore, pull request links and their refresh call; `test/session-mark.test.tsx`: spinner arc, dot, ErrorIcon and idle slot).
