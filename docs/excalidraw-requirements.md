# Excalidraw: requirements

**Status:** First version built · **Plugin:** `excalidraw` (folder `plugins/excalidraw/`) · **Date:** December 2026

## 0. Recommendation

Show the hosted Excalidraw MCP server's own app in the chat, the way Claude does. Pi Roam can already connect to that server as a plain MCP server, but it has no support for MCP Apps, so the tool would answer with text and no drawing. This plugin is the missing part: it is the **host** for that one app.

We show Excalidraw's app rather than build a drawing view of our own. It is the same code Claude shows, so the drawing, the animation and the editor are the same, and improvements to it arrive without a release here.

## 1. The experience we are matching

Read from the server's source (`github.com/excalidraw/excalidraw-mcp`) and from the hosted server's own answers (`https://mcp.excalidraw.com/mcp`):

1. You ask for a diagram. The agent reads the element format once (`read_me`), then calls `create_view` with the elements as one JSON string.
2. **The drawing appears while the agent is still writing it**, shape by shape, with the camera moving to what is being drawn.
3. The finished drawing stays in the chat, 4:3, with **Open in Excalidraw** and **Edit** when you point at it.
4. **Edit** opens the full Excalidraw editor over the whole window. What you change is still there when you close it.
5. When you ask for a change, the agent sees what you edited and continues from the drawing as it is now (`restoreCheckpoint`), instead of drawing it again.
6. **Open in Excalidraw** asks first, then uploads the drawing and gives you an excalidraw.com link.

## 2. What was checked before building

| Question | Answer |
| --- | --- |
| Does Pi Roam support MCP Apps? | No. Nothing in its MCP plugin reads a tool's `ui://` page |
| Can a plugin see a tool call while it is being written? | Yes: the session's `AgentConversation` view holds the unfinished answer. A tool's card is only drawn once the call is complete, so the live drawing needs a place of its own |
| Does the hosted server need an account? | No. It also answers each request by itself, without a session |
| Does its app run in Pi Roam's sandbox, which is stricter than Claude's (no origin of its own)? | Yes, tried in Chrome: it streams, edits and goes fullscreen with no errors. It cannot use the browser's storage there, so **the host has to keep the edits** |
| Can the live drawing move into its card without starting again? | Yes where the browser has `moveBefore`; elsewhere the app loads again and is given the whole drawing |
| How long does the server keep a drawing? | 30 days after it was last saved. We keep our own copy, so an older one still opens and can still be changed |

## 3. Scope

**In the first version**

1. `excalidraw_read_me` and `excalidraw_create_view`, answered by the hosted server.
2. The drawing appearing as it is written, then staying in the chat in its call's place.
3. The full editor over the whole window, closed with **Done** or Escape.
4. Edits kept on the Pi: there after a reload and on another device.
5. `excalidraw_edits`: what the person changed, and what the drawing holds now.
6. Changing an earlier drawing from where it stands, also after the server has dropped it.
7. **Open in Excalidraw**, with the address shown before it is opened.
8. A switch per place that takes the tools away.

**Not in the first version**

- Any other MCP App. The part that talks to the app is kept apart from what is Excalidraw's, so this can come later.
- A list of drawings outside the chat, or a drawing beside the chat.
- Two people editing one drawing at once: the last save wins.
- A server of your own instead of the hosted one.
- Dark drawings: Excalidraw's app draws dark lines, so a drawing is on white in both themes.

## 4. Requirements

### 4.1 Drawing

- R1. The live drawing shows from the first complete element, just above the message box, and moves to its place in the chat when the call is complete.
- R2. If the call never completes (stopped, failed), the live drawing goes away.
- R3. A drawing's app loads when it comes near the screen, not for every drawing in a long chat at once.
- R4. A failed call shows its reason and no empty drawing.

### 4.2 Editing

- R5. Fullscreen covers the whole window whatever the drawing is inside of, and leaves the chat where it was.
- R6. Edits are saved to the Pi about two seconds after the last change (the app's own delay). The hosted server is given them when the agent draws on, so `restoreCheckpoint` continues from them.
- R7. Someone who may only look sees the drawing; their edits are refused.

### 4.3 The agent

- R8. The answer to a drawing names its id and says how to continue from it, in our tools' names.
- R9. `excalidraw_edits` tells what changed since the agent drew it, across reloads.

### 4.4 Safety

- R10. The app runs in a sandboxed frame with no access to the Pi's page, sign-in or storage. It may load only from the hosts it declares, and only `https` ones.
- R10a. The frame carries no sign-in of its own, so its address is made for a signed-in person and is good for one load.
- R11. Messages are taken only from that frame, and each is checked. The app may call only its own three calls (save, read, export), never another tool.
- R12. A link the app asks for is shown in full and opened only when pressed.
- R13. Every answer from the server has a time limit and a size limit.

### 4.5 What leaves the Pi

- R14. Drawings go to `mcp.excalidraw.com` when they are drawn, a person's edits only when the agent draws on from them or the person exports the drawing. The app's code comes from there and from `esm.sh`. The README says so.

## 5. How it fits together

| Part | Does |
| --- | --- |
| `worker.ts` | the three tools and the short prompt section |
| `server.ts` | the session's drawings (`excalidraw.drawings`), the app's one-time address and the route serving it into its frame |
| `hosted.ts` | the calls to the hosted server |
| `stage.ts` | one app in its frame: the MCP Apps host, moving, fullscreen |
| `live-drawing.tsx` | follows the unfinished call and shows it above the message box |
| `drawing-card.tsx` | the drawing in its place in the chat |

## 6. Done when

- A scripted agent in a real browser streams a drawing, it moves into the chat without loading again, a person's edit survives a reload, and the agent reads that edit.
- The hosted server's real answers were tried, not only stand-ins.
- `npm run check` and the plugin's tests pass, and the docs are written.
