# my-pi-roam

My [Pi Roam](https://pi.dev) plugins: one repository, each plugin in its own folder under `plugins/`.

## Plugins

| Plugin | Name | What it does | Folder |
| --- | --- | --- | --- |
| [Web tools](docs/web-tools.md) | `web-tools` | `web_search` and `web_fetch` agent tools through Tavily and Exa, with per-place switches and API keys saved encrypted in Pi's vault | [`plugins/web-tools/`](plugins/web-tools/) |
| [Mermaid Studio](docs/mermaid-studio.md) | `mermaid-studio` | Mermaid diagrams in a live studio (side pane beside the chat), with agent tools and a `mermaid_render` chat card | [`plugins/mermaid-studio/`](plugins/mermaid-studio/) |
| [Memory](docs/memory.md) | `memory` | Curated memory the agents save across sessions, staged as drafts for review and injected as a frozen snapshot | [`plugins/memory/`](plugins/memory/) |
| [Learned skills](docs/learned-skills.md) | `learned-skills` | Procedures the agents learn as SKILL.md-format drafts, indexed briefly in the prompt and loaded on demand (`/learn`) | [`plugins/learned-skills/`](plugins/learned-skills/) |
| [Threads](docs/threads.md) | `threads` | A sidebar that groups sessions into Open, Working, Snoozed, Settled, Pinned and Archived, with two-line rows (status, machine · project, PR links), clearer status marks, quick Snooze/Settle actions, a snooze sheet and New's last project | [`plugins/threads/`](plugins/threads/) |
| [Session names](docs/session-names.md) | `session-names` | Names each session by what it is about, with the session's own model, in place of its first message; a name someone chose is never replaced | [`plugins/session-names/`](plugins/session-names/) |
| [Automations](docs/automations.md) | `automations` | Saved prompts on a schedule or webhook that start or wake a session, with run history, destructive-action guardrails and agent tools | [`plugins/automations/`](plugins/automations/) |
| [Todos](docs/todos.md) | `todos` | A small checklist card in the chat: the agent breaks its work into short steps, with a loading circle where it is now and a check for each step done | [`plugins/todos/`](plugins/todos/) |
| [Kanban](docs/kanban.md) | `kanban` | Kanban boards for a project: cards in columns, labels, dependencies and comments shared by people and agents, with agent tools | [`plugins/kanban/`](plugins/kanban/) |
| [Artifacts](docs/artifacts.md) | `artifacts` | One library for everything the agents make (Pi Roam's documents, widgets and canvases, and artifact pages), and pages with versions and a link through the Pi's own sign-in | [`plugins/artifacts/`](plugins/artifacts/) |
| [GenUI](docs/genui.md) | `genui` | Forms and charts in the chat: the agent asks for several things in one card and goes on with the answers, and draws bar and line charts that can be kept as a widget | [`plugins/genui/`](plugins/genui/) |
| [Excalidraw](docs/excalidraw.md) | `excalidraw` | Hand-drawn Excalidraw diagrams in the chat: they appear while the agent draws them, open in the full editor, and the agent carries on from what you changed (drawn by Excalidraw's hosted server) | [`plugins/excalidraw/`](plugins/excalidraw/) |
| [LiteLLM](docs/litellm.md) | `litellm` | Named LiteLLM gateways as model providers: address and keys in Pi's vault, models listed from the gateway, per-model API and cost overrides, key usage from the gateway | [`plugins/litellm/`](plugins/litellm/) |
| [Look](docs/look.md) | `look` | A flat, quiet look for the whole page: sidebar, chat, a one-line message box with folder, branch, model and context below it, requests, tabs and menus, in light and dark | [`plugins/look/`](plugins/look/) |

Each plugin's `README.md` is the source of truth for its latest behaviour; the pages in `docs/` explain each one in full.

## Installing on a Pi

This repository is a plugin suite: the whole repo is **one plugin source**, and Pi Roam discovers every plugin folder under `plugins/*`. On the machine Pi runs on:

```sh
pi-roam plugin install git:github.com/irfansofyana/my-pi-roam
```

Or from a local checkout: `pi-roam plugin install /full/path/to/my-pi-roam`. In the app: **Settings → Plugins** and add the source; from a session an agent can do it with `pi__control__plugins__install`.

## Adding a plugin

A plugin is a folder under `plugins/<name>/` with its own `plugin.json`, `plugin.ts` and facets (`server.ts`, `worker.ts`, `web.tsx`, …). The root `package.json` declares `"chord": { "plugins": ["plugins/*"] }`, so every folder there is picked up on the next Apply. Add its contract to `exports` in the root `package.json`:

```json
"./<name>/contract": "./plugins/<name>/contract.ts"
```

## Developing

```sh
npm install --ignore-scripts --legacy-peer-deps
npm run format
npm run check     # tsc, Biome, pi-roam plugin check
npm test          # server tests (node --test with /v1/testing/register)
npm run test:page # page tests (*.test.tsx), in a real Chromium (CHROMIUM_BIN names one)
```

After an edit: apply it to the running Pi — `pi__control__plugins__apply` from a session, or **Apply** on the Plugins page. Pi Roam's docs live in the docs plugin's tools (`pi__docs__tools`): start at `pi:pi-roam`, then `pi:writing-plugins`, `pi:plugins` and `pi:recipes`.

## License

[MIT](LICENSE)
