# Threads

A sidebar for Pi Roam's coding rail that groups sessions by what they need from you — **Open**, **Working**, **Snoozed**, **Settled**, **Pinned** and **Archived** — modeled after T3 Code's sidebar.

> **Not Pi Roam's Inbox.** Pi Roam's own **Inbox** (the button in the rail's foot) lists **requests** waiting on your answer. This plugin's **Open** group is a different thing: the sessions you haven't settled yet. A session blocked on a request appears in both — as the request in Pi Roam's Inbox, and as its session under Open.

## What it adds

- **A Threads tab in the coding app's rail**, beside the built-in **Projects** tab. Threads is the triage list; Projects keeps the project tree, Pinned, Search and every other section plugins contribute.
- **Groups**, decided on the page from each session's row facts, the person's own marks, the clock and the person's open requests:
  - **Pinned**: sessions you pinned (the coding app's own `pi.coding.pinned` mark), while not snoozed or settled.
  - **Open**: sessions in play that aren't currently working or pinned — finished, failed, idle, or with an open request. Always open.
  - **Working**: sessions whose agent is running, without an open request.
  - **Snoozed**: sessions put away until a time, or until you wake them.
  - **Settled**: sessions you are done with.
  - **Archived**: archived sessions below the root, folded by default; a press restores one and opens it (where its place gives Move).
- **Per-person filing marks** (`threads.filed`, `threads.filed-at`, `threads.snoozed-until`, `threads.failed-before`): private to each person, kept by Pi's things layer, so groups follow you across devices and other people in a shared workspace never see them.
- **Row menu items** on every session row, in the Threads tab and the project tree alike: **Snooze…**, **Wake** / **Reopen**, **Settle**. Pin / Unpin is the coding app's own.
  - **Snooze…** opens a sheet with the quick choices (30 minutes, 1 hour, tomorrow 9:00, next Monday 9:00, indefinitely), spans **In 1–24 hours** and **In 1–14 days**, and a **custom date and time** (`datetime-local`). A quick choice whose time an earlier one already gives is left out (on a Sunday, "next Monday" is tomorrow).
- **New** starts the start screen in the project of your last made session (falling back to the rail's root) when a session can start there; the add sheet otherwise.
- **Automatic return**: a snoozed session comes back to Open at its time (or early if it fails or asks you something since); a settled session comes back when it gets a new message.

## Behaviour

- A snoozed session wakes early if it fails or raises a request **after** it was snoozed; a failure or request already there when you snoozed it was put off with it. A finished answer alone never wakes it.
- An **indefinite** snooze never wakes by time: only by waking it yourself, or by failing or asking you something since.
- **Settle** isn't offered while a session works, and it clears the snooze and the pin. **Reopen** brings a settled session back to Open at once.
- Groups that can page (Open and the others) show **Load more** at the bottom while any list has more rows; the Archived group loads its own more.
- The chosen tab and each group's fold (including Archived) are kept per person on the device (page slots `threads.view`, `threads.fold`).

## Not here yet

- Two-line session rows (machine, project badge, pull requests) and hover quick **Snooze · Settle** / **Wake · Reopen** buttons — rows are the coding app's one-line `RailRowView` with actions in the right-click menu.
- Pull request tracking with the GitHub CLI (the reference's worker facet).
- Waking a snooze when an [Automation](https://github.com/dbachelder/pi-roam-automation) wait ends (depends on that plugin).

## Files

| File | Role |
| --- | --- |
| `plugin.json`, `plugin.ts`, `web-plugin.ts` | The manifest and the name makers |
| `contract.ts` | The four marks and the eight Selections the sidebar reads |
| `server.ts` | `serveMarks` and `serveSelections` |
| `grouping.ts` | Pure grouping rules (`groupOf`, `grouped`, `nextWake`, `returnedAt`) |
| `filing.ts`, `presets.ts` | The mark writes and the snooze times (quick choices, spans, custom field) |
| `asking.ts`, `snooze-sheet.tsx` | The snooze sheet's ask store and UI |
| `marks-held.ts` | Holds `MyMarks` for the rail's menu items |
| `use-waiting.ts`, `use-now.ts` | The person's open requests and the ticking clock |
| `actions.ts` | The row-menu items (`CodingRailActions`) |
| `rail.tsx`, `threads.tsx`, `threads.module.css` | The rail replacement (tabs, New, Projects sections), the Threads tab, Archived and the sheet |
| `web.tsx` | The web facet: replaces `RailView`, contributes the actions and texts |

## Development

```sh
cd ~/repos/my-pi-roam
npm run format
npm run check
npm test
```
