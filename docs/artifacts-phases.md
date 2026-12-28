# Artifacts — Phases and Progress

**This file is the source of truth for where the build is.** The spec (`docs/artifacts-requirements.md`) says what must be true. The plan (`docs/artifacts-plan.md`) says how each step is done. This file says which phase we are in, which requirements are therefore done, and what proves it.

**Status:** M2 landed, its pane, frame and library now checked in a real browser by `browser.test.ts`; Markdown pages are typed in live as they look, or as source (M3), inline HTML editing is not built; M4 share and the rest of M5 not started. · **Updated:** 2026-12-28 · **Builds on:** Pi Roam 1.11 and 1.12, `my-pi-roam` 0.2.0

## How an agent updates this file

1. **Before starting a phase**, set its row in the phase table to `in progress` and put the date in `Updated`.
2. **Before marking a phase done**, run its gate. A phase is done only when the gate command passes and, where the gate says so, the thing was applied and opened.
3. **When a phase lands**, set its row to `done`, add the commit sha, and tick its requirement rows in the coverage table. Never tick a requirement whose test has not run.
4. **When a requirement changes**, edit the spec first, then this table. A phase that loses a requirement keeps a note of where it moved.
5. **Never renumber requirements.** New ones append at the end of their section in the spec and get added here with the phase that will deliver them.
6. **Keep the header line true.** It is the first thing a person reads.

## Phases

| Phase | Plan tasks | Requirements | What lands | Gate | Status | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| **M0 — Groundwork** (half day) | 1 | R1, R2 | Plugin folder, `plugin.json`, kind declared, exports and README row | `npm run check && npm test` green; Plugins page lists Artifacts | done | 4699c0f |
| **M1 — Store** (half day) | 2, 3 | R3, R4, R5, R6 | Source, 20 revisions, stale-save refusal, size cap, share state with a stable slug, and the kind methods a tool will call | `npm test` green with the server suites | done | dc499cb |
| **M2 — Surfaces** (one day) | 4, 4b | R7, R8, R9, R10, R11, R22, R23, R24, R25, R26, R30, R33, R34, R35, R36, R37, R38 | Pane beside the chat, project page, rail section, library route | Apply, then open a page from a card, from the rail, and from `/library` at phone width | in progress (page view, library and rail landed; apply and the phone still to check) | e0419cb, 8aa7e13, f9b4d26, d1084d0, 486b618, f166d21 |
| **M3 — Editing** (half day) | 5, 6 | R12, R13, R14, R15, R16 | Inline text editing with the path map, source editor, debounced drafts | Edit inline, edit source, reload, both survive; stale save refused | in progress (source editor and download landed; preview, autosave and inline editing open) | a6e6ced, 0690311 |
| **M4 — Share** (half day) | 7 | R17, R18, R19, R20, R21 | The shared route, pin `latest` or a version, unpublish, owner-only access | Open the link on the phone signed in; a Viewer cannot; unpublish answers "not shared" | not started (share state is stored and tested; no route or view) | |
| **M5 — Finish** (half day) | 8, 9 | R27, R28, R29, R31, R32 | Prompt section (auto-trigger), restore, download one HTML file, docs, live smoke | Full gate green; one page made without being asked | in progress (guide, restore and download landed; `list` tool, prompt test, docs, live smoke open) | f2ecc77 |

Total: three working days. M2 is the first phase worth applying to the live Pi; before it everything is covered by server tests.

## Requirement coverage

Every requirement has exactly one delivering phase and one test that pins it. A row moves to `done` only when that test runs green. **◐** means partly met: the rest of that requirement is listed under "What is actually left".

| Req | What it says, short | Phase | Pinned by |
| --- | --- | --- | --- |
| ✅ R1 | A page is an `artifacts__page` thing in a project or Global | M0 | `smoke.test.ts` names the kind |
| ✅ R2 | Source is markdown or html, markdown by default | M0, M3 | `server.test.ts` "a Markdown page" |
| ◐ R3 | Source 4 MiB, rendered 23 MiB, refused not truncated | M1 | `server.test.ts` "refuses a source over the cap" — the 4 MiB source cap; no rendered cap |
| ✅ R4 | A revision per save, 20 kept | M1 | `server.test.ts` "writes a revision per save", cap test |
| ✅ R5 | A stale `expectedVersion` is refused (HTML) or merged (Markdown) | M1 | `server.test.ts` "refuses a write against a moved version", "merges a save made from an older version" |
| ✅ R6 | Share state on the page: off, slug, pin | M1 | `share.test.ts` |
| ◐ R7 | Clicking a page opens it beside the chat | M2 | `browser.test.ts` opens the pane at its address; from a tool card is untested |
| R8 | The pane keeps state across view switches | M2 | `pane.test.tsx` |
| ◐ R9 | Header: title, version picker, Share, open in tab, close | M2 | `page.test.tsx`, `browser.test.ts` — title, version picker, Restore, Edit, Download; no Share, no open in a tab |
| ✅ R10 | Sandboxed frame, never same-origin with scripts | M2 | `browser.test.ts` "runs an HTML page's own style and script" |
| ✅ R11 | The pane follows an agent update without reload | M2 | `browser.test.ts` "is typed in where it is read, live with the agent" |
| R12 | Inline text edits map back by node path, else refuse | M3 | `inline-edit.test.ts` |
| ◐ R13 | Source editor beside a live preview | M3 | Markdown: beside the editor where there is room, no test yet; HTML: a textarea, no preview |
| ◐ R14 | Autosave draft at leave, Save, or 2 s idle | M3 | `browser.test.ts` — Markdown is kept as typed; HTML has an explicit Save only |
| ◐ R15 | A hand edit and an agent edit never lose either | M3 | `server.test.ts` merge, `browser.test.ts` — Markdown keeps both; an HTML draft is refused, not kept |
| R16 | Inline edits never change structure | M3 | `inline-edit.test.ts` refusal cases |
| R17 | Publishing gives a link on the Pi behind the existing sign-in | M4 | `shared-route.test.ts` |
| R18 | The link survives updates; pin latest or a number | M4 | `shared-route.test.ts` |
| R19 | The shared view is chrome-free and phone width | M4 | page test at 390 px |
| R20 | Unpublish answers "not shared", the same slug returns | M4 | `shared-route.test.ts` |
| R21 | Only Participant publishes; the link is owner-only | M4 | `shared-route.test.ts` role cases |
| ◐ R22 | Tools: make, list, read, edit, write, revisions, restore, publish, unpublish | M2 (moved from M1: the tools are a worker facet, not a kind method) | `worker.test.ts`; publish and unpublish are withdrawn until M4 serves the link |
| ✅ R23 | `write` takes `expectedVersion` | M2 (moved with R22; the kind method already takes it) | `server.test.ts` |
| R24 | A tool call updates or opens the pane once | M2 | `pane.test.tsx` |
| ◐ R25 | A project's pages in one list, with title search | M2 | `library.test.tsx`; `browser.test.ts` lists a page made in a session |
| R26 | Rename, archive, delete, naming what it takes | M2 | `server.test.ts` delete, `library.test.tsx` — delete is tested; rename and archive are the things layer's generic rows |
| R27 | Prompt section: page-shaped and roughly 15 lines or more | M5 | `prompt.test.ts` |
| R28 | Prompt says keep it lean (CSS, SVG, summarized data) | M5 | `prompt.test.ts` |
| R29 | Plugin off removes section and tools | M5 | `prompt.test.ts` |
| R30 | The pane with no page lists the place's pages | M2 | `pane.test.tsx` |
| ✅ R31 | Any version can be made current, as a new version | M5 (moved earlier, with the pane's picker) | `restore.test.ts`, `page.test.tsx`, `browser.test.ts` |
| ✅ R32 | Download one self-contained HTML file | M3a (moved earlier) | Download in the pane's header and on the page |
| ✅ R33 | Project or Global, listed accordingly | M2 | checked live: Global carries Pi's real id, projects follow it in the filter |
| ✅ R34 | Full screen on a phone, shared or not | M2 | `page.test.tsx` pins the page view; checked live at 390 px with no horizontal overflow |
| ✅ R35 | Artifacts rail section across places, with the columns named | M2 | checked live in the coding rail's Projects tab: `artifacts.library` sits between Pinned and Places with place, `v<n>`, who, when and the badge; `library.test.tsx` pins the columns |
| ◐ R36 | Search and place filter; a row opens in main or pane | M2 | `library.test.tsx` pins the search; the place filter is live-checked, opening in the pane is open |
| ✅ R37 | The library has its own route, same list | M2 | checked live at `?app=artifacts.library`: the same list, Global resolved to Pi's id |
| ◐ R38 | New page from the rail or library, choosing the place | M2 | `library.test.tsx` pins the "Save to" picker, apart from the list's filter; the rail has no New |

## Phase detail

### M0 — Groundwork

- [ ] `plugins/artifacts/plugin.json`, `plugin.ts`, `contract.ts`, `test/smoke.test.ts`
- [ ] Kind registered with `version: 1`, make at Participant, empty methods
- [ ] `package.json` exports `./artifacts/contract`
- [ ] README row under Kanban
- [ ] Gate: `npm run check && npm test`

### M1 — Store

Done in `dc499cb`.

- [ ] `store.ts` with the revision table, modeled on `plugins/kanban/store.ts`
- [ ] `server.ts` implements `read`, `write`, `revisions`
- [ ] Size cap refuses at 4 MiB with the limit named
- [ ] Stale `expectedVersion` refused, current version in the message
- [ ] Prune to 20 revisions
- [ ] `publish`, `unpublish`, `shareState` with a stable 12-character slug and a validated pin
- [x] Gate: `npm test` 87/87, `npm run check` clean

### M2 — Surfaces

Note: R22 and R23 moved here from M1. The kind methods `readSource`, `writeSource` and `revisions` exist and are tested; the agent tools that expose them need this phase's worker facet.

- [ ] `contract.web.ts`: `PagePane`, `pagePaneRoute`
- [ ] `web.tsx`: `thingPage` with the page view, `SessionParts` side part, tool card
- [ ] `page-view.tsx`, `page-list.tsx`, `side-pane.tsx`, `artifacts.module.css`
- [ ] `library.tsx`, `library-route.ts`, `rail.tsx` via `CodingRailSections` (template: `git show dccf0f3^:plugins/mermaid-studio/rail.tsx`)
- [ ] Frame attributes copied from `pi.html-widgets`, no network
- [ ] Gate: apply, then click through card, rail, and `/library` at phone width

### M3 — Editing

- [ ] `inline-edit.ts` with `mapTextNode`, refusal on an unmappable path
- [ ] `inline-bridge.ts` posting `{ path, text }`, host saves through `write` with `expectedVersion`
- [ ] `draft.ts` with the 2 s idle flush, `source-editor.tsx` beside a live preview
- [ ] Gate: an inline edit and a source edit both survive a reload

### M4 — Share

- [ ] `shared-view.tsx`, `shared-route.ts` resolving by slug through the store
- [ ] Pin `latest` or a number; `on: false` and unknown slugs render "not shared"
- [ ] Owner-only check on the route
- [ ] Gate: open the link on the phone, signed in

### M5 — Finish

- [ ] `prompt.ts` contributed from `worker.ts`, the same way `plugins/todos/worker.ts` does
- [ ] `restore({ version })` appending, not rewriting
- [ ] `download.ts` and `downloadName`, Download beside Share
- [ ] `plugins/artifacts/README.md`, `docs/artifacts.md`
- [ ] Gate: `npm run check && npm test && npm run test:page`, then one page made without being asked

## Deferred (Batch 2)

Named here so nothing is silently dropped. No requirement numbers yet; each gets one when it enters the spec.

- A page refreshed by an `automations` binding.
- Buttons on a page that run an automation.
- Comments on a page, routed to the owner session.
- Search inside page source, not only titles.
- A page backed by a repository file, the design-sync split.

## Progress log

- **2026-12-28 — Markdown pages, and three bugs a real browser shows.** An HTML page drew unstyled and scriptless, since its `srcdoc` frame inherited the Pi page's content policy: it now loads from the plugin's own route. The pane stayed on "Loading…" until Refresh: it now follows the page live. The library left out pages made in sessions, where an agent makes them: it now lists a Selection over every place. Markdown is a second format and the default, on Pi Roam's shared text, edited live with the agent. The version picker shows a version; restoring is its own button. The `publish` and `unpublish` tools are withdrawn until a link is served. `npm run test:browser` is new. A review then found five more, fixed with tests: a ticked task was not saved, a press on a long page opened the editor at its top, a page's forms and links did nothing, and a format left out was guessed wrong for a piece of HTML and for a readme with a centred title.

- **2026-12-27 — M0 done** (commit `4699c0f`). Plugin skeleton, `artifacts.page` kind, exports and README row; `npm run check` clean, `npm test` 80/80. Rulings: a minimal `server.ts` was needed in Task 1 because `pi-roam plugin check` refuses a plugin with no facet; icon `web_asset` is not in `PLUGIN_ICONS`, `description` is; README stub written early for the same check. Worktree at `~/repos/my-pi-roam-artifacts` on branch `artifacts`.

- **2026-12-27 — M1 done** (commit `dc499cb`). Store with one row per revision, 20 kept, stale-save refusal naming the current version, 4 MiB cap refused with the size named, share state with a stable 12-character slug and a version pin; `npm run check` clean, `npm test` 87/87. Rulings: a Chord transaction holds one table, so `publish` checks its pin in a read-only transaction and writes the share row in another, and `clear` deletes in two; the slug is generated without a uniqueness lookup (60 random bits, collision needs about 3e9 pages); `PageSource` carries twice the cap so a write just over 4 MiB reaches the store and is refused with its size named instead of failing a schema check silently. R22 and R23 moved to M2 because the tools are a worker facet.

- **2026-12-27 — M2a done** (commit `e0419cb`). Worker facet with `thingTools` offering `make`, `read`, `write`, `revisions`, `publish`, `unpublish`, and `PAGE_GUIDE` with the 15-line bar and the lean rule; `npm run check` clean, `npm test` 89/89. Ruling: the kind's `instructions` reach a session that holds a page of that kind, so the worker test pins the guide's text and the tool namespace rather than the assembled prompt; the assembled prompt is checked at the M2 gate on the live Pi.

- **2026-12-27 — M2b done** (commit `8aa7e13`). Web facet: `contract.web.ts` with the pane token and route, `web.tsx` contributing the side pane, `side-pane.tsx` listing pages and opening one in a sandboxed frame, `page-frame.tsx` with a `default-src 'none'` CSP and no `allow-same-origin`; `npm run check` clean, `npm test` 89/89. Rulings: the pane asks for the source when it opens and on Refresh, because revisions live in a table rather than the thing's live state, so R11 (follow an agent's save without a reload) is not met yet; the page test for the pane was written and removed, because `npm run test:page` fails for every page test in this worktree (15/15 pass in the main checkout), which is the symlinked `@earendil-works` packages breaking module identity under `--preserve-symlinks`. It should be written again after the branch lands on main.

- **2026-12-27 — M2c done** (commit `f9b4d26`). The pane asks for the page's newest source on open and every 3 s while it shows it, so an agent's save arrives without a reload; Refresh asks at once. Ruling: polling instead of a live subscription, because revisions live in a table rather than the thing's live state; making the source live (a text, as mermaid does) is the cleaner fix and would let the pane follow pushes, at the cost of reworking the store. Cost if wrong: a query every 3 s for one open pane.

### What is still open in M2

- R9's header is partial: version shown and Refresh, no version picker, no Share, no open in a new tab.
- R24: a tool call does not open or update the pane by itself; the person opens it from the "+" menu.
- R25, R26: the project's own page listing and rename/archive/delete are the things layer's generic rows today.
- R35 to R37: no rail section and no library route yet.
- The pane's page test waits for main, where `npm run test:page` runs (15/15 there, 0 in this worktree).

- **2026-12-27 — M3a done** (commit `a6e6ced`). The pane edits a page's source in a textarea and saves it as a new revision with `expectedVersion`, and downloads the page as one self-contained HTML file. R13 is partial (no live preview beside the editor yet) and R14 is partial (explicit Save, no 2 s autosave); R32 done. `npm run check` clean, `npm test` 89/89.

- **2026-12-27 — M2d and M3b done** (commits `d1084d0`, `f2ecc77`). The `make` and `write` calls have a card in the transcript, and `restore` exists as a kind method, as a tool, and in the pane's version picker (`0690311` on main). Merged onto main in `fa13038`; `npm run check` clean, `npm test` 101/101, `npm run test:page` 15/15.

- **2026-12-27 — audit against the code on main.** The three docs were behind the code: the table still read "M3 not started" while M3a and M3b had landed, and it read `R22` as done while `list` was never written. Corrected here, with `◐` on the six requirements that are half met (R2 markdown, R3 rendered cap, R9 Share and open in a tab, R13 preview, R14 autosave, R22 `list`). No code changed in this pass.

- **2026-12-27 — applied to the Pi and walked** (commit `eae1d44`). `pi-roam apply` reloaded server and web but left a worker on `PathError: unresolvable path ["artifacts.page","ticks",0,"gives"]`; `pi-roam restart` rebuilt it clean. The walk found three bugs the page stand-ins could not: Global's workspace was `""` (Pi's placeholder), which no address segment takes, so the library threw on its first render — the root row from `useRolePlaces` carries its real id in `path[0]`, and `useLocate` refuses `""` outright; `useThings(place)` also lists pages coming down from above, so a page in Global was listed under every project (filter `row.from === null || row.from === place.workspace`); and a page had no opens-with, so a row opened it inside the library app (fixed by answering `{ view: PageView }` from `making`, and by naming the view on the link). Verified live: the library at `?app=artifacts.library`, its rows with place/version/who/when/badge, a row opening the page view, New making a page in Global and landing on it, the rail section between Pinned and Places in the rail's Projects tab, and the page view at 390 px with no horizontal overflow.
- Note: `kanban.store` is broken on this Pi independently of artifacts (`table "kanban.cards": version 1 is recorded with another definition`), which the restart log shows at every start.

- **2026-12-27 — R35's columns** (commit `e004279`). A library row now reads place, `v<n>`, who saved it last, when, and the share badge, in R35's order, and the rail's compact form is pinned by its own page test (same rows and search, no New control). `npm run check` clean, `npm test` 103/103, `npm run test:page` 20/20.

- **2026-12-27 — `stats`, the page's own page, and the library** (commits `486b618`, `f166d21`). A kind method `stats` answers a page's revision count, its newest save's time and author, and its share state, granted by the read tick, so a listing costs one call per page; it needed no store schema change, because the newest kept revision's number is the true count (versions keep counting past the 20 kept). The page kind gained a `thingPage` view, `page-view.tsx`: the frame full screen with its version picker, a Restore that writes a new revision, Download and Refresh. `library.tsx` lists every page the reader can reach, newest save first, with place, revision count, when and a share badge, a title search, a place filter and New in a chosen place; `rail.tsx` contributes the same rows as a coding-rail section. Rulings: `action.run` is one call at a time per visit and answers `busy` to a second, so every read goes through `action.overlap` (this also fixed the pane, which had been losing its own revision list); a listed page's name comes live from the things layer while its stats come from the store, so the library joins the two per row instead of copying a title into the store, and a rename never goes stale. `npm run check` clean, `npm test` 103/103, `npm run test:page` 19/19.

- **2026-12-27 — the `list` tool landed** (this commit). `artifacts__page__list` answers `{ pages: [{ page, name }] }` for the pages the agent can read in its place and above it, from `ThingsList` with `ticks` filtered to `read`; test first in `worker.test.ts` ("lists the pages the session's agent can read"), which failed with `tools.artifacts__page__list does not exist` before the code. R22 is now met. `npm run check` clean, `npm test` 102/102.

## What is actually left

Everything below was checked against `plugins/artifacts/` on main, not against the older "still open" notes.

**M2 — what the live apply found and what is still open**
- Applied and walked on the Pi. Three bugs only a live run could show, all fixed in `eae1d44`: Global carried `""` as its workspace, which no address segment takes, so the library's first render threw; `useThings` also lists pages coming down from above, so one page was listed under every project; and a page's own view was not its opens-with, so a row opened it inside the library app.
- A body rail section draws only in the coding rail's **Projects** tab (the threads rail owns the rail), which is where `artifacts.library` now shows, between Pinned and Places.
- Still open: a row opening in the pane when a session is open (R36).
- R24: a tool call still does not open the pane; the person opens it from the "+" menu.

**M3 — editing**
- R12 and R16: no inline editing of an HTML page, and no path map.
- R13 to R15: an HTML page's source has no preview and no kept draft, so a refused save leaves the text in the editor only. Markdown pages meet all three.

**M4 — share**
- Nothing is built: no shared view, no route, no pin resolution, no owner check. The store side (`publish`, `unpublish`, `shareState`, stable slug, tested pins) is done and green.

**M5 — finish**
- R27–R29 have no test of their own; the guide text is pinned in `worker.test.ts`, and whether the plugin switch removes it is unverified.
- The live smoke on the Pi has not been run since the merge.

## Ready to merge

Merged onto main in `fa13038`; the branch `artifacts` did its job and is no longer needed. After any change on main the three things to re-run are `npm run check && npm test && npm run test:page`, then apply through `pi__control__plugins__apply`, then the smoke: ask an agent for a page, open the pane, edit the source, save, watch it follow, then download.
