# Threads

A sidebar for Pi Roam's coding rail that groups sessions by what they need from you — **Open**, **Working**, **Snoozed**, **Settled**, **Pinned** and **Archived**. It is modeled after [T3 Code](https://t3.codes)'s sidebar: every thread starts unsettled, and the goal of opening one is to close it — answered, settled, or no longer needed.

## Not Pi Roam's Inbox

Pi Roam's own **Inbox** is the button in the rail's foot (blue dot when something waits): a list of **requests** — questions and approvals raised by agents or people — across your workspaces (`RequestInbox`, "Waiting for me"). This plugin's **Open** group is a different axis: the **sessions** you haven't settled yet, whether or not anything is asked of you.

So a session blocked on a request appears in both places, on purpose: the request in Pi Roam's Inbox (needs an answer), and the session under Threads' **Open** (needs to be settled eventually). We read `RequestInbox` only to tell a working agent that is parked on a request from one actually running.

## What it adds

- **Threads and Projects tabs** in the coding app's rail. **Threads** is the triage list; **Projects** is the coding app's own rail (Search, Pinned, the project tree, and any section other plugins contribute).
- **Groups**:
  | Group | What is in it |
  | --- | --- |
  | **Pinned** | Sessions you pinned with the coding app's own pin; shown while there are any. Hidden while snoozed or settled. |
  | **Open** | Sessions in play that aren't currently working or pinned: finished, failed, idle, or with an open request. Always open. |
  | **Working** | Sessions with a run going and no open request. |
  | **Snoozed** | Sessions put away until a time, or until you wake them. |
  | **Settled** | Sessions you are done with. |
  | **Archived** | Archived sessions below the root, folded by default. A press on one restores it and opens it (where its place gives Move). |
- **Row menu actions** on every session row (in both tabs):
  - **Snooze…** opens a sheet: quick choices **30 minutes**, **1 hour**, **tomorrow at 9:00**, **next Monday at 9:00** and **indefinitely**; spans **In 1–24 hours** and **In 1–14 days**; and a **custom date and time** (`datetime-local`). A quick choice whose time an earlier one already gives is dropped (on a Sunday, next Monday is tomorrow).
  - **Wake** / **Reopen** — bring a snoozed or settled session back to Open at once.
  - **Settle** — mark the session done (not offered while its agent works); it returns to Open when it gets a new message. Settling clears its snooze and pin.
- **New** starts the start screen in the project of your last made session (falling back to the rail's root) when a session can start there; the add sheet otherwise.
- **Per-person marks**: the groups are yours alone. Other people in a shared workspace don't see them, and they follow you across devices.

## How it works

- Four private marks on each session (`contract.ts`): `threads.filed` (`""`, `snoozed`, `settled`, `returned`), `threads.filed-at`, `threads.snoozed-until` and `threads.failed-before`.
- Eight Selections (`threads.unfiled`, `returned`, `revived`, `pinned`, `working`, `snoozed`, `settled`, `made`) are the server's slices of sessions below the rail's root; the page pools them and decides each row's group (`grouping.ts`), because a server condition can't read the clock or the person's open requests. `made` (sessions by `madeAt`, newest first) gives New its last-made project.
- Archived sessions come from the things layer's `ArchivedList` (`useArchived`), filtered to sessions; restoring uses the parent place's Move (`archiveWorkspace({ archived: false })`) and then opens the session.
- Open requests are read from Pi Roam's `RequestInbox` (`use-waiting.ts`): a session whose agent is waiting on a request counts as **Open**, not **Working**.
- A clock (`use-now.ts`) ticks at the next snooze's end; an expired snooze is stored as a return (`threads.filed = "returned"`, `threads.filed-at = <when it came back>`), once.
- The snooze sheet is owned by the rail (`snooze-sheet.tsx`): the row menu item only records whom to ask (`asking.ts`), waiting for the menu to close first (a menu is a sheet on a phone).
- Each row is the coding app's own `RailRowView` over the rail's `RailModel`, so clicking, the row menu, drag mentions, the status mark and the time keep working as in the project tree.

## Differences from the community plugin

This is an independent implementation in `my-pi-roam`; it doesn't install or copy `dbachelder/pi-roam-threads`. It covers the core triage idea (groups, snooze with spans/custom/indefinite, settle, wake, archived restore, New's last project, per-person marks), renamed its "Inbox" group to **Open** to avoid colliding with Pi Roam's own Inbox of requests, and leaves out:

- **two-line rows** (machine, project badge, PR links), the status wording and hover quick **Snooze · Settle** / **Wake · Reopen** buttons — our rows use the coding app's built-in one-line row, actions in the right-click menu;
- **pull requests** on session rows with the GitHub CLI (their worker facet);
- waking a snooze when a **wait** from the Automation plugin ends.

## Install

It ships with `my-pi-roam`. Apply the plugins on the Pi (`pi-roam plugin install /path/to/my-pi-roam` once, **Apply** on the Plugins page after edits).

## Files

See `plugins/threads/README.md` for the file map.
