# Threads

A sidebar for Pi Roam's coding rail that groups sessions by what they need from you — **Needs you**, **Pinned**, **Working**, **Open**, **Snoozed**, **Settled** and **Archive** — with a second row line of status, machine, project and GitHub pull requests, quick Snooze/Settle actions, and a snooze sheet. It is modeled after [T3 Code](https://t3.codes)'s sidebar: every thread starts unsettled, and the goal of opening one is to close it — answered, settled, or no longer needed.

## Not Pi Roam's Inbox

Pi Roam's own **Inbox** is the button in the rail's foot (blue dot when something waits): a list of **requests** — questions and approvals raised by agents or people — across your workspaces (`RequestInbox`, "Waiting for me"). This plugin's **Open** group is a different axis: the **sessions** you haven't settled yet, whether or not anything is asked of you.

So a session blocked on a request appears in both places, on purpose: the request in Pi Roam's Inbox (needs an answer), and the session under Threads' **Needs you**. We read `RequestInbox` only to tell a working agent that is parked on a request from one actually running, and to show **Needs you** on its row.

## What it adds

- **Threads and Projects tabs** in the coding app's rail. **Threads** is the triage list; **Projects** is the coding app's own rail (Pinned, the project tree, and any section other plugins contribute). The headings of both tabs share one look, the coding app's own Pinned, Archive and Global included.
- **A small top**: **New** and the apps (Automations, Artifacts, Kanban, any plugin's header section) share one row, the apps as icons named by their tooltips. On a phone they are rows with their words. One **Search** (⌘K) stands above the tabs, for both.
- **Recents** on the Projects tab: the chats that live in no project stand under one heading that folds, the newest five first with **Show more**, instead of loose above the projects. Pinned chats stay under Pinned. With all things shown, a chat's own things don't open below it here; its header still lists them.
- **Groups**:
  | Group | What is in it |
  | --- | --- |
  | **Needs you** | Sessions that failed or have an open request, first in the list. |
  | **Pinned** | Sessions you pinned with the coding app's own pin; shown while there are any. Hidden while snoozed or settled. **Pin** and **Unpin** are in a session's row menu on both tabs, and in ⌘K for the session shown. |
  | **Working** | Sessions with a run going and no open request. |
  | **Open** | The other sessions in play: finished or idle. |
  | **Snoozed** | Sessions put away until a time, or until you wake them. |
  | **Settled** | Sessions you are done with. |
  | **Archive** | Archived sessions below the root, folded by default. A press on one restores it and opens it (where its place gives Move); shown only when there are some. |
- **Zero-count groups are hidden**; with nothing in play at all the list says `No open sessions.`
- **Folded projects say what goes on in them** (Projects tab): `2 need you`, `1 failed` or `3 working` at the row's end, the most pressing one, with all of them in the tooltip. An open project says nothing, as its sessions' own marks do. Snoozed and settled sessions don't count.
- **Tabs**: the full-bleed divider under the Threads/Projects tabs stays; the labels sit at the rail's text inset, the active tab uses `--semantic-typography-ui-label`, and the indicator is a 2px `--semantic-color-text-link` bar.
- **Two-line session rows**: the coding app's own `RailRowView` (name and link) on line one ending in a **status word** — `Wakes 9:00` / `Snoozed`, `Needs you`, `Failed`, `Done` (none while working in the Working group, and none idle) — then our line two with **machine** (only when it isn't This device: `CloudIcon` and its name, or `Other machine` as fallback), **project** (its name after a `·` separator; its own folder's name outside a project) and **pull request links** (`#<number>` + state, each a GitHub link). With none of these the row is one line.
- **Status marks**: the web facet overrides the sessions plugin's `SessionMark` token — a 16px accent ring (`--semantic-color-text-link`) while working, an 8px accent dot unread, an `ErrorIcon` failed (reason in the name and tooltip), an empty 16px slot idle. It is the mark at the coding row's end (the Threads meta line carries no second mark and no Working label).
- **One left edge**: the top actions, search field and rows share the rail's icon column, and a session's name starts where its second line does (its fold, which opens nothing in this flat list, is hidden).
- **Quick actions** overlay the row's end under the pointer or focus: **Snooze** and **Settle**, or **Wake** / **Reopen** (hidden on touch devices; the row menu has them there). The whole two-line row is the click target and its hover/selection fill covers both lines.
- **Row menu actions** on every session row:
  - **Snooze…** opens a sheet: quick choices **30 minutes**, **1 hour**, **tomorrow at 9:00**, **next Monday at 9:00**, **indefinitely**; spans **In 1–24 hours** and **In 1–14 days**; and a **custom date and time** (`datetime-local`). A quick choice whose time an earlier one already gives is dropped (on a Sunday, next Monday is tomorrow).
  - **Wake** / **Reopen** — bring a snoozed or settled session back to Open at once.
  - **Settle** — mark the session done (not offered while its agent works); it returns to Open when it gets a new message. Settling clears its snooze and pin.
- **New** starts the start screen in the project of your last made session (falling back to the rail's root) when a session can start there; the add sheet otherwise.
- **Per-person marks**: the groups are yours alone. Other people in a shared workspace don't see them, and they follow you across devices.

## Pull requests

- **Found by the worker** (`worker.ts`): shell tool results (`bash`, `powershell`) and user messages of a session's conversations. A shell command counts when it runs `gh pr create|edit|merge|close|reopen|checkout|review|comment|update-branch|ready`: the URL it names, or the URL printed on its own line by `create`/`edit` (ignored when `gh pr list`/`status`/`search`/`api` is in the same command). A user message's GitHub PR URLs always count. Commands that can change state mark stored pull requests due again.
- **Stored and read by the server** (`pulls-server.ts`): `SessionPulls` is a per-session remote object (`pulls: listOf(Pull)`), admitting anyone present in the session. Its `refresh` claims the due rows and runs `gh pr view <url> --json title,state,isDraft` on the machine the conversation worked on (`reachMachine`, no token in Pi). Due: every 5 minutes open/draft, hourly closed, never merged; never-synced rows are due at once. Rows are removed on `SessionRemoved`.
- **Updated on the page** (`pull-links.tsx`): while a row shows pull requests it checks every minute (and on visibility change) and calls `refresh` for those due.

## How it works

- Four private marks on each session (`contract.ts`): `threads.filed` (`""`, `snoozed`, `settled`, `returned`), `threads.filed-at`, `threads.snoozed-until` and `threads.failed-before`.
- Eight Selections (`threads.unfiled`, `returned`, `revived`, `pinned`, `active`, `snoozed`, `settled`, `made`) are the server's slices of sessions below the rail's root; the page pools them and decides each row's group (`grouping.ts`), because a server condition can't read the clock or the person's open requests. `made` (sessions by `madeAt`, newest first) gives New its last-made project.
- Archived sessions come from the things layer's `ArchivedList` (`useArchived`), filtered to sessions; restoring uses the parent place's Move (`archiveWorkspace({ archived: false })`) and then opens the session.
- Open requests are read from Pi Roam's `RequestInbox` (`use-waiting.ts`): a session whose agent is waiting on a request is in **Needs you**, not **Working**.
- A clock (`use-now.ts`) ticks at the next snooze's end; an expired snooze is stored as a return (`threads.filed = "returned"`, `threads.filed-at = <when it came back>`), once.
- The snooze sheet is owned by the rail (`snooze-sheet.tsx`): the row menu item only records whom to ask (`asking.ts`), waiting for the menu to close first (a menu is a sheet on a phone).
- Machine names come from `useMachines`, This device's from `useThings(..., ThisDevice)`, the session's folder and machine from `useConversationLocation`; the project follows the machine after a dot separator.

## Differences from the community plugin

This is an independent implementation in `my-pi-roam`; it doesn't install or copy `dbachelder/pi-roam-threads`. It follows the same triage model (groups, snooze spans/custom/indefinite, settle, wake, archived restore, New's last project, per-person marks, two-line rows, quick row actions and GitHub pull requests), renamed its "Inbox" group to **Open** to avoid colliding with Pi Roam's own Inbox of requests, and differs in these ways:

- **row look**: no pull request popover (each PR is its own inline link with #number and state), the status word sits at the first line's end and quick actions take its place on hover/focus (the built-in time/mark end is hidden), no project badge at all (machine · project), and our status marks are the clearer ring/dot/ErrorIcon replacement of `SessionMark`;
- **no waits**: waking a snooze when a wait from an external Automation plugin ends (our own Automations plugin has no waits);
- **English only** (no translations for these strings yet).

## Install

It ships with `my-pi-roam` (devDependency: `@earendil-works/pi-roam` 1.11.0; runs on Pi Roam 1.10.0 too). Apply the plugins on the Pi (`pi-roam plugin install /path/to/my-pi-roam` once, **Apply** on the Plugins page after edits).

## Files

See `plugins/threads/README.md` for the file map.
