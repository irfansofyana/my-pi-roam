# Mermaid Studio

Draw Mermaid diagrams in Pi Roam: a live studio beside the chat, a section in the coding rail, and agent tools that read, edit and render Mermaid diagrams.

## What it adds

- **Mermaid diagrams** (kind `mermaid-studio.diagram`): a Mermaid diagram the people and the agents write together, one live text several editors type into at once. Each has its **studio** view, a Mermaid Live Editor–style workspace: a top bar with the Diagram / Split / Code switch, Templates and Download menus (SVG, PNG, `.mmd`) and fullscreen; a **Code** panel with the live CodeMirror editor, line count and Copy code; a **Preview** panel on a dotted canvas to drag and zoom, Fit, Copy diagram and a warning when Mermaid can't draw the source; and a start gallery of templates (flowchart, sequence, class, state, ER, gantt, pie, journey, mindmap, timeline, git graph, quadrant).
- **A side pane in a session** (`mermaid-studio.pane`): open it from the session area's "+" menu to keep the studio beside the chat while talking with the session's agent. Its first screen lists the diagrams the reader sees there and makes a new one in Global. Each row has a **⋯** menu to **Rename** or **Delete** the diagram like a file (and the diagram's header has the same menu).
- **Diagram theme**: a Theme menu in the studio's top bar (`Match Pi Roam`, `Light diagram`, `Dark diagram`) that changes only the drawing's Pele CSS variables, never the app's colours; kept in `localStorage` (`mermaid-studio.theme`), and baked into copied and downloaded SVG/PNG. Light and Dark are colourful Mermaid-style palettes (lavender/purple nodes in light, indigo/blue in dark; vivid `--pele-series-1…8` for charts). Per-node colours in the source (`classDef`, `style`) are honoured by Pele; `%%{init: …}%%` themes are ignored.
- **The `mermaid_render` direct tool**: the agent draws a Mermaid diagram inline in the chat, as its call's card, with its code one copy away.
- **Agent tools for the kind** (behind code mode, `mermaid_studio__diagram`): `make`, `read`, `write`, `edit`. Writing a diagram's code updates every open studio at once (the live text).

## How it draws

Elanor's `Diagram` draws the Mermaid source with the page's own **Pele** engine (the one Markdown diagrams use), so the plugin bundles no renderer of its own and the drawing follows the page's theme.

## Files

| File | Role |
| --- | --- |
| `plugin.json`, `plugin.ts`, `web-plugin.ts` / `contract.web.ts` | The manifest and the name makers; the side pane token and its route shape |
| `contract.ts` | `DiagramKind` (live text, `readText` / `writeText` / `edit`, ticks Read and Write), `DiagramText`, `DiagramView` |
| `server.ts` | `thingServer`: the kind's live text server, its methods and `making` |
| `worker.ts` | The kind's code-mode tools (`make`, `read`, `write`, `edit`) and the direct `mermaid_render` tool |
| `web.tsx` | The kind's page, the side pane, the rail section, the tool card, the texts |
| `studio.tsx` | The studio: modes, toolbar, templates, copy and download |
| `mermaid-diagram.tsx` | `Diagram` wrapped to read its drawn SVG back for copy and download |
| `templates.ts` | The starting templates |
| `side-pane.tsx`, `tool-cards.tsx`, `tools.ts` | The side pane, the `mermaid_render` card, shared names |

## Development

```sh
cd ~/repos/my-pi-roam
npm run format
npm run check
npm test
```
