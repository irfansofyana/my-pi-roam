# Artifacts — Requirements

**Status:** Reviewed · **Plugin:** `artifacts` (folder `plugins/artifacts/`) · **Date:** December 2026

## 0. Recommendation

Build a native **Artifacts** plugin in `my-pi-roam`: pages the agents make, kept as project things, opened beside the chat, edited by hand or by the agent, and shared through Pi Roam's own sign-in with no external host.

The shape is Grok Bot Pages (a page outlives the chat, the owner keeps it current, a link keeps working) with Claude Artifacts' editing and version history, built on parts Pi Roam already ships: the `SessionParts` side pane, the sandboxed HTML frame, project roles, and versions kept per artifact.

Not greenfield everywhere. `pi.html-widgets` already writes HTML and keeps every version. `mermaid-studio` in this repo already proves the pane. What no plugin has is a **durable page** that belongs to a project, carries a share link, and can be edited in place.

## 1. The experience we are matching

### 1.1 Grok Bot Pages

Sources: `docs.grok.com/grok-bot/pages`, `docs.grok.com/grok-bot/make-and-share-a-page`.

- A page is what a Bot turns its work into: a report, dashboard or tracker. It lives in the Bot's Library. A chat answer scrolls away, a page stays.
- Content can hold text, tables and charts, images the agent made, filters and tabs that change only the view, **buttons that run one of the Bot's routines or one action in a connected app**, and numbers that refresh from connected apps when someone opens the page.
- Only the Bot and the page's buttons change what a page holds, and the Bot always edits the **same** page, so a link already sent keeps working.
- Sharing is private by default, with levels: people you invite, everyone at the team, everyone in the organization, anyone with the link. A shared page gets its own address on `pages.grok.bot`. Only the owner changes who can open it.
- Live data asks each viewer **Allow live data** or **Keep snapshot**, and reads as that viewer with their own connections, so two people can see different numbers.

**Worth copying:** the page outlives the chat, the link is stable across edits, buttons do real work, and the share dialog belongs to the owner.

**Not ours to copy:** per-viewer connections and organization-level sharing. We have one person.

### 1.2 Claude Artifacts

Sources: `claude.com/features/artifacts`, `support.claude.com` (share artifacts, artifacts admin guide), `code.claude.com/docs/artifacts`.

- A live interactive page, edited by talking to Claude, on the canvas, or on the phone; versions kept; export to PPTX, XLSX, CSV, PDF, MP4, HTML.
- Roles: Viewer, Commenter, Contributor (changes the artifact's data but not its code, only for artifacts that store shared data), Editor (makes changes).
- Claude Code publishes a page from a session to a private URL, and an editor republishing over a stale copy is **refused**, then merges onto the newer version and publishes again.
- Unpublishing is one-way and its stored data is deleted.

**Worth copying:** version history, the stale-copy refusal, the role ladder, and the pane-first feel where the artifact is beside the conversation.

## 2. What Pi Roam already gives us

| Need | Already in Pi Roam | Where |
| --- | --- | --- |
| Pane beside the chat | `sidePart({ token, title, icon, component, route, keepMounted })` on `SessionParts` | `plugins/mermaid-studio/web.tsx` in this repo |
| Sandboxed HTML rendering | frames with their own sandbox, a state bridge, versions kept | built-in `pi.html-widgets` |
| Project roles and sharing | things with Viewer, Participant (Write) and Editor | built-in `pi.things` |
| Sign-in on the phone | owner link, tokens, invite page | built-in `pi.sign-in` |
| Reachable address | public address, port forwards | built-in `pi.public-address`, `pi.ports` |
| Durable store | per-kind tables, revisions | built-in `pi.durable` through the thing kind |

**What is missing:** a page that survives its session, a stable share link, an edit surface beside the preview, and a place to keep all artifacts a person can browse.

## 3. Scope

**In v1**

1. A page the agent makes or updates, stored as a project or Global thing, with versions.
2. The page opening on the right of the chat when clicked.
3. Editing in place (inline text) and editing the source, both writing versions.
4. Sharing a stable link on the Pi, behind the sign-in the phone already has.
5. An agent tool set so the agent can make, update, list and publish pages.
6. A way to browse every page in a project, and reopen one from the pane.
7. Restoring any kept version, and downloading the page as one HTML file.
8. A short prompt section so the agent reaches for a page when the answer suits one, and a switch that removes both.
9. An Artifacts section in the coding rail and a library page, holding every page across projects and Global.

**Not in v1**

- Public anonymous links, external hosts (here.now, Gist, Radius).
- Inviting other people, contributor roles, comments on a page.
- Scheduled refresh of a page by a routine (that lands with automations integration in Batch 2).
- Buttons that run routines (Batch 2, needs the automation run contract).
- A page backed by a file in the repository (Batch 2).
- Export to PPTX, XLSX or PDF. One self-contained HTML file is in v1.
- Per-viewer live data.

## 4. Requirements

### 4.1 Data

- **R1.** A page is one thing of the kind `artifacts__page`, made in a project place or in Global, with a title and a source.
- **R2.** Source is either `html` (one self-contained document) or `markdown` (a live text, rendered as it is read). Default `markdown`; a whole HTML document is `html` unless said otherwise.
- **R3.** Source is capped at **4 MiB**. A rendered page must also be **23 MiB or smaller**, the same guard Claude Code applies. A write above either limit is refused with the limit named, not truncated.
- **R4.** Every save writes a revision with a number, a time and who saved it (a person or a session's agent). **20 revisions** are kept per page, the same number Claude Code retains; past them, a step inside one author's run of saves goes first, never the first revision or the newest five.
- **R5.** A save may name `expectedVersion`. If the page has moved past it, the save is refused and the refusal names the current version, the same way Claude Code refuses a stale publish. A Markdown page merges it with what was written since instead.
- **R6.** Share state lives on the page: off, or on with a slug and a pin (`latest` or a version number). The slug is generated once and never changes.

### 4.2 The pane

- **R7.** Clicking a page or its tool card in the transcript opens it in a side pane to the right of the chat, in the same session, with the chat still usable.
- **R8.** The pane keeps its state when the person switches to another view of that area and comes back (`keepMounted`).
- **R9.** The pane header shows the title, the version shown (with a picker), Share, Open in a tab, and Close.
- **R10.** The body renders the source in a sandboxed frame using the same sandbox attributes the built-in `pi.html-widgets` uses. Never `allow-same-origin` together with `allow-scripts`.
- **R11.** When the agent updates the page while the pane is open, the pane follows to the new version without a reload, and says so when the shown version is no longer the newest.

### 4.3 Editing

- **R12.** Inline mode: text nodes in the frame become editable, and a change is written back to the source by node path. If a node cannot be mapped back unambiguously, that node is not editable and says so.
- **R13.** Source mode: the whole source in a code editor beside a live preview, saving as one revision.
- **R14.** Both modes autosave to a draft; a draft only becomes a revision when the person leaves the edit, presses Save, or stops typing for 2 seconds, whichever comes first.
- **R15.** An edit by hand and an edit by the agent in the same second must not lose either change: on a Markdown page both are kept; on an HTML page the later save against a moved version is refused with the current version named, and the draft is kept.
- **R16.** Inline edits never change structure: no adding or removing elements, no reordering, no changing attributes except text content. Structural changes go through the agent or the source editor.

### 4.4 Share

- **R17.** Publishing turns share on with the current version pinned as chosen (`latest` by default), and gives a link. The link is a route on the Pi itself, opened with the same sign-in the phone already uses. No anonymous access, no external host.
- **R18.** The link keeps working when the page changes. With pin `latest` it shows the newest version; with a pinned number it always shows that version.
- **R19.** The shared view renders the page alone, without chat chrome, and it works at phone width.
- **R20.** Unpublishing turns the link off. The link then answers "not shared" rather than a 404. Re-publishing gives the same slug back.
- **R21.** Only a person or session with Participant on the page's place can publish or unpublish, and a shared link never grants edit. The link opens for the owner's signed-in session only; a project Viewer or Participant reads the page in the app and never through the link.

### 4.5 Agent tools

- **R22.** Tools on the page kind, behind code mode, named `make`, `list`, `read`, `edit`, `write`, `revisions`, `restore`, and, once a shared link is served, `publish` and `unpublish`.
- **R23.** `write` takes `expectedVersion` so an agent working from a stale read is refused (HTML) or merged (Markdown) rather than overwriting a person's edit.
- **R24.** A tool call whose page is open beside a chat updates that pane and, when the page was just made, opens it once.

### 4.6 Browsing

- **R25.** A project's pages are listed in one place (the plugin's page inside the project), newest first, with title, who last saved, when, and share state; a search over the list matches a page's title.
- **R26.** A page can be renamed, archived and deleted like a file. Deleting names what it takes with it (its revisions and its share link).

### 4.7 Triggering

- **R27.** While the plugin is on, every agent gets a short prompt section: when a deliverable is page-shaped (a dashboard, report, tracker or small interactive tool) and stands alone at roughly 15 lines or more, call `make` instead of writing the markup into the transcript. Asking for "a page" reaches the same tool.
- **R28.** The prompt section also says to keep a page lean: CSS and SVG before images, no embedded photos, data summarized rather than inlined, because a styled page costs output tokens like any other answer.
- **R29.** Switching the plugin off removes the prompt section and the tools together, so the agent answers in the transcript instead.

### 4.8 Reopening, restoring and taking it with you

- **R30.** The pane with no page chosen lists the pages of the place it sits in, so a page closed or scrolled away is two presses away.
- **R31.** Any version in the picker can be made current. Restoring writes it as a new version, so nothing already in history is lost.
- **R32.** A page can be downloaded as one self-contained HTML file, from the pane and from the page's own page.

### 4.9 Where a page may live, and who sees it

- **R33.** A page can be made in a project or in Global, like a diagram. A project page is listed and shared with the project; a Global page is the person's own.
- **R34.** On a phone the page opens full screen without chat chrome, shared or not. The pane beside a chat is the wide-screen form of the same view.

### 4.10 The library

- **R35.** An **Artifacts** section sits in the coding rail beside sessions and Automations, listing every page the person can read across all projects and Global, newest first, with title, place, version count, who last saved, when, and a share badge. It is contributed through `CodingRailSections`, the same registry `pi.coding` uses.
- **R36.** The rail list searches titles and filters by place (one project, Global, or shared only). Choosing a page opens it in the main area, or in the pane beside the chat when a session is already open.
- **R37.** The library is also a page of its own at its own route, showing the same list and search, so a phone reaches it full screen where the rail collapses.
- **R38.** A new page can be made from the rail or the library, choosing its place, without opening a session first.

## 5. What a person does

1. In a session: "make me a page of this week's sessions". The agent calls `make`; a card appears in the transcript with a small preview.
2. Click the card. The page opens on the right; the chat stays.
3. Click a heading on the page and type. The draft saves, the version ticks to the next number.
4. Ask the agent for a change in the same breath. It writes a new version; the pane follows.
5. Press Share. A link is copied. Open it on the phone, signed in, full screen.
6. Later, ask the agent to update the page. The link shows the new version.

## 6. Security and limits

- The frame is sandboxed with the built-in frame's attribute set. Scripts may run; same-origin must not be granted with scripts.
- The frame is self-contained: no network at all, `default-src 'none'` with inline styles and scripts allowed, so a page cannot call out or pull a remote asset. Grok Pages and Claude artifacts both hold this line.
- A page source is untrusted input on render, including when it came from an agent.
- The shared route answers only when share is on, and only to a signed-in owner session.
- No new runtime dependency: no QR library, no markdown-html library we do not already have.

## 7. Test plan

- Server: make, write with `expectedVersion`, refused stale write, revision cap, share on/off, slug stability, delete.
- Page: pane opens with the piece, version picker, restore writes a new version, inline edit maps back and refuses an unmappable node, source editor saves one revision, pane follows an agent update, the page downloads as one file.
- Trigger: with the plugin on, the prompt section names `make`; with the plugin off, neither the section nor the tools is given.
- Library: the rail section lists pages across projects and Global, search and the place filter narrow it, and the library route renders the same list at phone width.
- Route: shared view answers only when on, phone width layout, pinned version shows the pinned one, a Viewer's session cannot open it.
- Security: a source with a script does not reach the host page; `allow-same-origin` is absent; a page asking for a remote image gets nothing.

## 8. Acceptance criteria

- [ ] A page made by the agent opens beside the chat from its card.
- [ ] With the plugin on, a page-shaped answer calls `make` without being asked; with it off, the tools are gone.
- [ ] Inline text edit and source edit both land as versions and survive a reload.
- [ ] A stale save is refused and names the current version.
- [ ] Restoring an old version makes it current and keeps the history.
- [ ] The page downloads as one HTML file that opens on its own.
- [ ] The rail shows Artifacts with every page across projects, and the library route opens the same list full screen.
- [ ] Share gives a link that works on the phone, signed in, with no external host, and a Viewer cannot use it.
- [ ] The link survives an update with pin `latest`, and a pinned version stays pinned.
- [ ] Unpublish makes the link answer "not shared", and republish returns the same slug.
- [ ] `npm run check` and `npm test` pass; page tests pass where added.

## 9. Decisions I need from you

1. **Naming.** `artifacts` with the kind `artifacts__page`, or something else (`pages`, `canvas` is taken by the built-in).
2. **Edit mode.** My default for v1 is both: inline text plus a source editor. Say if you want source only.
3. **Share mechanism.** My default is an app route on the Pi, which uses the existing sign-in and sandbox. The alternative is a raw HTTP route on the Pi's own listener through the `LinkOpened` hook, which gives a chrome-free URL but needs its own auth check. The first is less code and less risk.

## 10. Batches

- **Batch 1 (v1 above):** page kind, versions, restore, download, pane, both edit modes, share route, agent tools, project list, prompt section, rail section and library.
- **Batch 2:** a page refreshed by an `automations` binding, buttons that run an automation, comments on a page routed to the owner session, search inside page source, a page backed by a repository file.

Estimated effort for Batch 1 at the pace of the other plugins in this repo: three working days, most of it the pane, the share route and the library.
