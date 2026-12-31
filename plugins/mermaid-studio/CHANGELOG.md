## Unreleased

### Added

- **Ask the agent** in the side pane puts the diagram into your message; `@` finds diagrams too. The agent reads the code as it is when you send.
- The drawing can be dragged, zoomed at the pointer (Ctrl or ⌘ with the wheel, or a pinch) and by keyboard, and shown whole with **Fit**.

### Fixed

- Zoom goes past the pane's width: a wide diagram used to stop growing there.
- In a narrow pane the code and the drawing share the height and scroll in themselves.

## [0.1.0]

### Added

- The **Mermaid diagram** kind (`mermaid-studio.diagram`) over a live text, with its **studio** view: Diagram / Split / Code modes, copy diagram (SVG) and copy code, download SVG / PNG / `.mmd`, zoom and fullscreen, and templates.
- A **side pane** in a session (`mermaid-studio.pane`) to keep a diagram's studio beside the chat, and a **Mermaid section** in the coding rail listing the diagrams in Global.
- Agent tools behind code mode (`make`, `read`, `write`, `edit`) and the direct `mermaid_render` tool that draws a diagram inline in the transcript.
