# Artifacts

One library for what the agents make (artifact pages, and Pi Roam's own documents, widgets and canvases), and pages an agent and a person write together: Markdown edited live beside the chat, or self-contained HTML in a sandboxed frame, with versions, a library and a link that opens a page alone.

**Status:** in development. What it does is in [docs/artifacts.md](../../docs/artifacts.md), the requirements in [docs/artifacts-requirements.md](../../docs/artifacts-requirements.md), progress in [docs/artifacts-phases.md](../../docs/artifacts-phases.md).

## Files

- `contract.ts`, `messages.ts`, `plugin.ts`: the page kind, its methods and ticks, the library's selection, the words.
- `server.ts`, `store.ts`, `thinning.ts`: the kind served; its revisions, format and share state; which revisions go past the bound.
- `frame.ts`: the route and content policy an HTML page's frame loads from.
- `worker.ts`: the agent's tools and prompt section.
- `page-body.tsx`, `markdown-page.tsx`, `page-frame.tsx`: a page's header and body, in the pane (`side-pane.tsx`) and on its own page (`page-view.tsx`).
- `formatted.ts`, `shapes.ts`, `formatted-style.ts`, `editor-view.ts`: typing in a Markdown page as it looks: the editor's decorations, where they go, their look, and the way to the editor's CodeMirror.
- `caret.ts`, `markdown-source.ts`, `task-line.ts`: where a press on the rendered page is in its source, and a task's tick.
- `move-to-project.ts`: moving a session's page to its project.
- `share-panel.tsx`, `shared-view.tsx`, `shared-route.ts`: sharing a page, and the screen its link opens.
- `tool-cards.tsx`: the agent's calls in the chat, each naming its page.
- `library.tsx`: the library page and rail section: every kind it lists, its filters and New.
