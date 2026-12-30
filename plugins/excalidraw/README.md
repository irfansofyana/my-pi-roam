# Excalidraw

Hand-drawn [Excalidraw](https://excalidraw.com) diagrams in the chat, as Claude shows them: a diagram appears while the agent is still writing it, stays in the chat, opens in the full editor, and the agent carries on from what you changed.

It shows the app of the hosted Excalidraw MCP server (`https://mcp.excalidraw.com/mcp`, no account needed). Pi Roam has no support for MCP Apps, so this plugin is the host for that one app.

## What leaves the Pi

- **The agent's drawings** go to `mcp.excalidraw.com` when they are drawn. That server says it keeps them for 30 days.
- **Your edits** are kept on the Pi. They go to that server when the agent draws on from the drawing, and when you press **Open in Excalidraw**, which uploads the drawing to excalidraw.com and gives you a link.
- **The app's code** comes from `mcp.excalidraw.com`, and the browser loads Excalidraw itself from `esm.sh`. Without the internet no drawing shows.

Don't use it for diagrams that may not leave the Pi: switch the tools off for that place.

## What it adds

- **Three direct tools:**
  - `excalidraw_read_me`: the element format, read once before the first drawing.
  - `excalidraw_create_view`: draws `elements`, a JSON array as text. Its answer names the drawing's id. An array that starts with `{"type":"restoreCheckpoint","id":"…"}` draws on from an earlier drawing as it stands now, your edits included.
  - `excalidraw_edits`: what you changed by hand in a drawing, and a list of what is in it now.
- **The live drawing**, just above the message box while the call is being written. When the call is complete it moves to its place in the chat without loading again. If the call is stopped or fails, it goes away.
- **The drawing in the chat**, 4:3 and as wide as the text around it. Point at it (or tap it) for **Edit** and **Open in Excalidraw**.
- **The editor** over the whole window. **Done** or Escape closes it. Edits are saved about two seconds after the last change, and are there after a reload and on another device.
- **A link asks first:** its address is shown in full, and opens only when you press **Open**.
- **A switch:** the tools are an Agent tools kind (`excalidraw.tools`), so a place can switch them off in Settings. Off there, the tools and their prompt section are not given.

Someone who may only look at the session sees the drawings; their edits are refused.

## Safety

- The app runs in a sandboxed frame without an origin of its own: it can't reach the Pi's page, sign-in or storage. It loads only from the `https` hosts it declares.
- The frame's address is made for one load by a signed-in person (`excalidraw.app-address`).
- Messages are taken from that frame alone. The app may ask to read, save or export a drawing, and nothing else.
- Every answer from the hosted server has a time limit (30 seconds) and a size limit (8 MB).

## Known limits

- Drawings are on white in dark mode too: Excalidraw's app draws dark lines.
- Two people editing one drawing: the last save wins.
- In a browser without `moveBefore`, the app loads a second time when the drawing moves into the chat.
- Changes to Excalidraw's hosted app arrive without a release here, for better or worse.

## Files

| File | Role |
| --- | --- |
| `plugin.json`, `plugin.ts`, `messages.ts` | The manifest, the name maker and the texts |
| `contract.ts` | The drawings kind (`excalidraw.drawings`, one per session), the tools kind (`excalidraw.tools`), the app's one-time address, the tools' names and limits |
| `worker.ts` | The three tools and the prompt section |
| `server.ts` | The drawings kind's methods, the switch, the app's address and the route that serves it |
| `hosted.ts` | The calls to the hosted server |
| `store.ts` | The drawings' table: elements, and what a person changed |
| `elements.ts` | Pure: reading elements, the camera over a whole drawing, places of texts, the list for the agent |
| `frame.ts` | The frame's address, sandbox and policy |
| `stage.ts` | One app in its frame: the MCP Apps host, moving, the whole window |
| `stage-bar.tsx` | What the page shows over an app: loading, the link's question, **Done** |
| `live-drawing.tsx`, `drawing-card.tsx` | The drawing above the message box, and in its place in the chat |
| `use-drawings.ts` | What the page asks of the session's drawings |
| `web.tsx`, `excalidraw.module.css` | The web facet and the styles |
| `test/hosted-stand-in.ts` | A stand-in for the hosted server, so no test needs the internet |
| `test/elements.test.ts`, `test/server.test.ts`, `test/worker.test.ts` | Pure, server and agent tests |
| `test/browser.test.ts` | A scripted agent in a real browser: streams, moves, edits, reloads, draws on |

## Development

```sh
npm run format
npm run check
npm test
npm run test:browser
```
