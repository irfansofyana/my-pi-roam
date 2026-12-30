# Excalidraw

A plugin for Pi Roam that puts hand-drawn [Excalidraw](https://excalidraw.com) diagrams in the chat, the way Claude does. Ask for a diagram, watch it appear shape by shape, edit it, and ask for changes.

## Using it

1. **Ask for a diagram:** "Draw how a request goes through our app." It appears above the message box while the agent writes it, then moves into the chat.
2. **Edit it:** point at the drawing (or tap it) and press **Edit**. The full Excalidraw editor covers the window. Press **Done** or Escape when you are finished; your changes are saved by themselves.
3. **Ask for a change:** "Add a cache between the server and the database." The agent first reads what you changed, then draws on from the drawing as it is now.
4. **Take it elsewhere:** **Open in Excalidraw** uploads the drawing to excalidraw.com and shows you the link before opening it.

## What leaves the Pi

Drawings are made by Excalidraw's hosted server, `mcp.excalidraw.com`, as they are in Claude:

| What | Goes where | When |
| --- | --- | --- |
| A drawing by the agent | `mcp.excalidraw.com`, which says it keeps it for 30 days | when it is drawn |
| Your edits | stay on the Pi, then `mcp.excalidraw.com` | when the agent draws on from that drawing |
| A drawing you share | excalidraw.com | when you press **Open in Excalidraw** |

Your browser also loads Excalidraw's code from `esm.sh`. For work that may not leave the Pi, switch the tools off for that place under **Agent tools** in Settings.

## How it works

Excalidraw's MCP server comes with an *MCP App*: a page of its own that a chat shows in a frame and talks to. Pi Roam can connect to MCP servers but doesn't show their apps, so this plugin does that for Excalidraw's.

- The agent has `excalidraw_read_me`, `excalidraw_create_view` and `excalidraw_edits`. The first two are the hosted server's own tools under our names; the third is ours, because the app's note about an edit would otherwise never reach the agent.
- The page follows the unfinished call and passes what is written so far to the app, which draws it. The frame then moves into the chat as it is, so nothing flickers or loads again (in browsers with `moveBefore`; others load it once more).
- The Pi keeps its own copy of each drawing, with your edits. It gives that copy back to the hosted server before the agent draws on from it, so an old drawing can still be changed after the server dropped it.
- The app runs in a sandboxed frame that can't reach the Pi's page, sign-in or storage, and may ask for three things only: read, save and export a drawing.

The requirements and what was checked before building are in [excalidraw-requirements.md](excalidraw-requirements.md); files, safety and known limits are in `plugins/excalidraw/README.md`.
