# Mermaid Studio — `mermaid-studio`

Draw Mermaid diagrams in Pi Roam: a live studio in the coding rail and beside the chat, with agent tools that read, edit and render diagrams.

- **Source:** `plugins/mermaid-studio/` in this repository
- **Plugin name:** `mermaid-studio`
- **Kind:** `mermaid-studio.diagram` — a Mermaid diagram over a live text (`readText`, `writeText`, `edit`)
- **Requires:** Pi Roam's built-in `pi.harness`

## What it adds

### The studio (a diagram's view)

Opened from the coding rail's **Mermaid** section or a diagram's link. Three modes:

| Mode | Shows |
| --- | --- |
| **Diagram** | the drawn diagram (zoom, fullscreen) |
| **Split** | the code editor beside the diagram (stacked on a narrow screen) |
| **Code** | the live code editor alone |

- **Copy diagram** (the drawn SVG), **Copy code**; **Download** SVG, PNG or `.mmd` (PNG at 2×).
- **Templates**: flowchart, sequence, class, state, ER, gantt, pie, user journey, mindmap, timeline, git graph, quadrant chart.
- Edits are autosaved as a collaborative text (like Pi Roam's documents): people and agents type into the same text at once and see each other's changes live.
- Read is Viewer, Write is Participant.

### Drawing engine

Elanor's `Diagram` (`@earendil-works/elanor-markdown/react`) draws the Mermaid source with the page's own **Pele** engine — the one Markdown diagrams use (Pele renders every Mermaid 12.1 diagram type). The plugin bundles no renderer; colors come from Pele's CSS variables and follow the page's theme.

### Side pane in a session

`mermaid-studio.pane` — in a session, open it from the session area's **+** menu to keep the studio beside the chat while you talk with the session's agent. Its start screen lists the diagrams you see there (the session's and those coming down from Global) and **New diagram** makes one in Global.

### Coding rail section

Below Places: the diagrams in Global (Pi root), each row opening its studio, and **New diagram**.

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
| `rail.tsx`, `side-pane.tsx`, `tool-cards.tsx`, `tools.ts` | The rail section, the side pane, the `mermaid_render` card, shared names |
| `messages.ts` | The texts |
| `test/server.test.ts` | `kindServer` tests: make input, read/write/edit by a writer, a viewer reads without writing |

## Development

```sh
cd ~/repos/my-pi-roam
npm run format
npm run check
npm test
```
