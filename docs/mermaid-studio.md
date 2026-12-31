# Mermaid Studio — `mermaid-studio`

Draw Mermaid diagrams in Pi Roam: a live studio beside the chat, with agent tools that read, edit and render diagrams.

- **Source:** `plugins/mermaid-studio/` in this repository
- **Plugin name:** `mermaid-studio`
- **Kind:** `mermaid-studio.diagram` — a Mermaid diagram over a live text (`readText`, `writeText`, `edit`)
- **Requires:** Pi Roam's built-in `pi.harness`

## What it adds

### The studio (a diagram's view)

A Mermaid Live Editor–style workspace, opened from a diagram's link or its mention:

- **Top bar**: brand, a segmented mode switch — **Diagram** / **Split** / **Code** — Templates menu and Download menu (SVG, PNG at 2×, `.mmd`), fullscreen (Esc exits).
- **Responsive by container**: the studio follows the width of the pane it is in (CSS container queries, not the window): under 44rem the code and preview panels stack and get taller touch room; under 30rem the brand text hides, the mode segments get bigger and the template cards wrap to narrower columns.
- **Code panel** (left in Split): the live collaborative editor (`TextEditor`, CodeMirror) with the line count and Copy code in its bar.
- **Preview panel** (right in Split): a dotted canvas with the drawn diagram, zoom (− / % / +, **Fit** shows it whole, a press on the % goes back to its own size), Copy diagram (the drawn SVG). Drag to move about; Ctrl or ⌘ with the wheel, or a trackpad's pinch, zooms at the pointer; with the canvas in focus `+`, `-` and `0` (fit) do the same.
- **Diagram theme** — the **Theme** menu in the top bar: *Match Pi Roam*, *Light diagram* or *Dark diagram*. Only the drawing's colours (Pele's CSS variables on its figure) change; the app around it stays as it is. The choice is kept in this browser, and Copy diagram / Download SVG / PNG bake the current Pele palette into the exported SVG so the file keeps the theme it was drawn in.
  - **Light / Dark diagram are colourful, Mermaid-style palettes**: light gives lavender nodes (`#ececff`) with purple borders (`#9370db`) and pale-yellow clusters (`#ffffde`), like Mermaid's default theme; dark gives indigo nodes (`#26324d`) with blue borders (`#7aa2f7`) — each with a vivid 8-colour series that drives pie charts, git graphs and the other chart diagrams (Pele's `--pele-series-1…8`).
  - **Per-node colours work too**: Pele honours Mermaid's `classDef` and `style` directives in the source (try the **Colourful flowchart** template). `%%{init: …}%%` theme directives are ignored (the studio's Theme menu picks the palette instead).
- **Start gallery**: an empty diagram shows the templates as cards — flowchart, sequence, class, state, ER, gantt, pie, user journey, mindmap, timeline, git graph, quadrant chart.
- Edits are autosaved as a collaborative text (like Pi Roam's documents): people and agents type into the same text at once and see each other's changes live.
- Read is Viewer, Write is Participant.

### Drawing engine

Elanor's `Diagram` (`@earendil-works/elanor-markdown/react`) draws the Mermaid source with the page's own **Pele** engine — the one Markdown diagrams use (Pele renders every Mermaid 12.1 diagram type). The plugin bundles no renderer; colors come from Pele's CSS variables and follow the page's theme.

### Side pane in a session

`mermaid-studio.pane` — in a session, open it from the session area's **+** menu to keep the studio beside the chat while you talk with the session's agent. Its start screen lists the diagrams you see there (the session's and those coming down from Global) with **New diagram** (makes one in Global). Each row is treated like a file: its **⋯** menu has **Rename** (inline rename) and **Delete** (delete needs the workspace's Move tick, rename the Rename tick — Editor and above); a diagram's pane header shows its name with the same menu. Deleting asks to confirm and cannot be undone.

**Where a diagram lives:** a diagram is a thing of kind `mermaid-studio.diagram` living in one place (workspace) — Global when made with **New diagram**, or the session's workspace when the agent makes it there. Its text is kept in Pi's store with the thing (`store.sqlite`), and the usual roles apply (Viewer reads, Participant writes).

**Ask the agent**, in the pane's header, puts the diagram into your message in the chat, where you go on writing. The agent gets its code as it is when you send. `@` in any message finds diagrams the same way.

### Agent tools

- **`mermaid_render`** (direct tool): `{ code, title? }` — draws a Mermaid diagram inline in the chat, as the call's card, with its code one copy away.
- **`mermaid_studio__diagram`** (behind code mode): `make`, `read`, `write`, `edit`. Writing a diagram's code updates every open studio at once.

## Files

| File | Role |
| --- | --- |
| `plugin.json`, `plugin.ts` | Manifest (icon `draw`, requires `pi.harness`) and the `plugin()` name maker |
| `contract.ts` | `DiagramKind` (live text; `readText` / `writeText` / `edit`; ticks Read and Write), `DiagramText`, `DiagramView`, `DiagramId` |
| `contract.web.ts` | The page maker, the `DiagramPane` side-part token and its route shape |
| `server.ts` | `thingServer`: the kind's text server, its methods and `making` |
| `worker.ts` | `thingTools` (`make`, `read`, `write`, `edit`) and `thingHarness` with the direct `mermaid_render` tool |
| `web.tsx` | The kind's page, the side pane, the rail section, the tool card, the texts |
| `studio.tsx` | The studio: modes, toolbar, templates, copy and download |
| `mermaid-diagram.tsx` | `Diagram` wrapped to read its drawn SVG back out of the DOM for copy and download |
| `templates.ts` | The starting templates |
| `side-pane.tsx`, `tool-cards.tsx`, `tools.ts` | The side pane, the `mermaid_render` card, shared names |
| `messages.ts` | The texts |
| `test/server.test.ts` | `kindServer` tests: make input, read/write/edit by a writer, a viewer reads without writing |

## Development

```sh
cd ~/repos/my-pi-roam
npm run format
npm run check
npm test
```
