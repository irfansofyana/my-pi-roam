# Artifacts

One library for everything the agents make, and pages an agent and a person write together: opened beside the chat, edited in place, kept with their versions, shared by a link. It combines Grok's Bot Pages (a page outlives the chat) with Claude's Artifacts (a canvas beside it).

## Beside Pi Roam's own kinds

Pi Roam comes with Markdown documents, HTML widgets and canvas boards. This plugin doesn't replace them: the library lists them with the artifact pages, and the agents are told to use them.

| For | The agent makes |
| --- | --- |
| A report, plan or notes | a **document** |
| A dashboard, chart or interactive tool | a **widget** |
| A sketch or diagram to move around | a **canvas** |
| Something you call an artifact, or that needs versions or a link | an **artifact page** |

What each keeps today: artifact pages have versions and a link; widgets have versions; documents and canvases have neither. An existing artifact page stays one, and is updated in place: an automation that refreshes a page goes on doing so.

## Two kinds of page

- **Markdown**, the default: a live document. Press on its text, or Edit, and type from there; there is no Save. A task's checkbox ticks it in the source. The agent and everyone who has the page open work on the same text at once, so neither overwrites the other. Leaving the editor (Done, another view, a closed or reloaded tab), or the page after ticking a task, keeps a version.
- **HTML**, for what Markdown can't do (a chart, a small tool): one self-contained document drawn in a sandboxed frame. Edit shows its source; Save writes a version. What is typed is kept until Save or Cancel, also when the page is left, but not over a reload of the tab. When someone saves meanwhile the header says so, and Save then puts yours on top, with theirs kept as a version. A page with no styles of its own is drawn in the reader's light or dark with a plain font; one that has any look of its own is left as it is. The frame reaches no network: styles, scripts, images and fonts must be in the document. The agent is told which addresses its page asks for that the frame blocks. A form runs the page's own handler and sends nothing. A link shows its whole address over the page, and opens in a new tab once the reader presses Open. A download the page itself starts is blocked, because one could carry data out unseen; Download, under ⋯ in the header, saves the page.

A page made without a format is HTML when its source is a whole HTML document, or a piece of one with no Markdown in it, else Markdown. Pages from before Markdown pages stay HTML.

## Typing in a Markdown page

A page is typed in as it looks: headings, bold, links, lists and checkboxes are drawn while you type. The marks that make them (`**`, `#`, a link's address) show only where the caret is. A table, diagram, formula, code block, or a paragraph with raw HTML or a formula in it is drawn whole; put the caret in it, by a press or an arrow key, and that block alone shows its Markdown. Ctrl or Cmd with B, I or E makes the words selected bold, italic or code. **Markdown** in the header switches to the whole source, with the rendered page beside it in a wide view, and **Formatted** back.

What is typed in is the Markdown itself, drawn formatted, so nothing you don't touch is ever rewritten, and edits made at once merge as they do in the source.

How: `formatted.ts` adds decorations to Pi Roam's own live editor, whose CodeMirror it reaches through the editor's element (`editor-view.ts`), because `TextEditor` takes no extensions. If a Pi Roam update moves that, or the page is longer than 150,000 characters, the source view opens instead; `npm run test:browser` says so after an update.

Not alike yet: a paragraph broken over several source lines keeps those breaks while typed in, and a table is typed in as Markdown, not cell by cell.

## Where pages are

- **Beside the chat:** the pane's `+` menu, Artifact. New page there makes one in the session's project, so the project's other sessions see it; in the session when there is no project, or you may not make pages in it. An agent's call in the chat's steps names its page, with Open. **Ask the agent** puts the page into your message in the chat, where you go on writing; the agent reads the page as it is when you send. `@` in any message finds pages the same way.
- **The library** (`?app=artifacts.library`, and the coding rail's Projects tab): every artifact page, document, widget and canvas in Global, in projects and in sessions, the last changed first. An icon tells what a row is, and two filters narrow the list by type and by place. A document, widget or canvas opens in Pi Roam's own view of it. **New** makes a document, a canvas or an artifact page (a widget is written by an agent). The arrow in an artifact page's header goes back to the library, and **Back to Coding** above the library to the sessions. A new artifact page opens with its name selected, and Enter goes on to its text. A press on a page's name renames it later (Rename under ⋯ on a phone, where the window's bar shows the name), for whoever may rename things there. An artifact page's icon tells HTML from Markdown, and a place that is a session says so; a page last saved before rows had this shows the plain icon until its next save. An agent's page goes to its session's project when the agent may make pages there. By default a session's agents have no role above their session, so the page stays in the session, the agent is told so, and **Move to project** in the page's header puts it there, keeping its versions and its link. The button shows when you may make that move: Admin of the page, and Move in both places. A page last saved before the library read its rows from the page shows no version until its next save.

## Versions

20 are kept: the first, the newest few, and past the bound a step inside one author's run of saves goes before anything else, so many small agent edits don't push out what a person wrote. Picking one in the header, by its number and time, shows it and changes nothing; "Restore this version" makes it current as a new version. Around an agent's change to a Markdown page, what was there before is kept as a version too, under the name of whoever typed last. One page's saves run one at a time, so edits made at once give no version twice.

## Sharing by link

**Share** in the header gives a page a link that opens the page alone, on the whole screen, with nothing to change it with. It always shows the newest version, live, or stays at the one picked under "Shows" (that version is then never dropped). **Stop sharing** ends it, also in a tab that has it open: the link then says the page is not shared. Sharing again gives the same link back.

The link opens **only for an owner of this Pi, signed in**. There is no anonymous link and no outside host. Anyone else with a role on the page reads it in the app, not through the link, whoever shared it. Sharing takes Write on the page.

The link starts at the Pi's public address when it has one, so it works on another device; on a Pi without one, it starts at the address the browser is at. Where the browser gives no clipboard (a page not served over HTTPS), Copy isn't offered: press the link to select it.

How: `SharedLink` (`server.ts`) names the page a slug stands for, live, to owners alone; `shared-view.tsx` is an app of its own (`artifacts.shared`, unlisted) that draws it.

## The agent's tools

`make`, `list`, `read`, `edit` (exact replacements), `write` (the whole source), `revisions`, `restore`, `publish` (answers the link), `unpublish`, under `artifacts__page__` in code mode. A Markdown `write` with the version it read is merged with what was typed since; an HTML one is refused when stale.

## How an HTML page is served

`frame.ts` serves a revision from the plugin's own route, with its own content policy, at an address signed for one load. An inline (`srcdoc`) frame would inherit the Pi page's policy, which blocks every inline style and script.

## Tests

`npm test`, `npm run test:page`, and `npm run test:browser` (a real Chromium: a page's scripts run, the pane opens, the library lists a session's page, live typing, a shared link). Set `CHROMIUM_BIN` when Chromium is not found. Pi Roam 1.12 dropped the module `test:page` needs, so that one runs on 1.11. Pi Roam 1.11's Markdown renderer (`elanor-markdown` 0.3.0) shows bold and italic text with its asterisks; 1.12's does not.
