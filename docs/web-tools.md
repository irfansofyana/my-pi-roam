# Web tools — `web-tools`

Web search and page fetch for a session's agent, through **Tavily** and **Exa**, with API keys saved encrypted in Pi's vault.

- **Source:** `plugins/web-tools/` in this repository
- **Plugin name:** `web-tools`
- **Requires:** Pi Roam's built-ins `pi.secrets`, `pi.shell-env`, `pi.harness` (all default)

## What it adds

### Tools (direct, model-facing)

- **`web_search`** — ranked source candidates from Tavily or Exa.
  - `query` (1–2000 chars, required)
  - `provider`: `auto` (default), `tavily` or `exa`
  - `intent`: `general` (default), `semantic` or `code` — semantic and code route `auto` to Exa
  - `profile`: `fast`, `balanced` (default) or `thorough` — maps to Tavily `search_depth` (fast/basic/advanced) and Exa `type` (fast/auto/deep-lite)
  - `maxResults` 1–20 (default 5)
  - `includeDomains`, `excludeDomains` (at most 20 each)
  - `publishedAfter`, `publishedBefore` — ISO dates; full timestamps only with `provider: "exa"`
  - Answers `{ provider, query, results: [{ title, url, snippet, provider, publishedAt?, author?, score? }], truncated }`
  - `auto` picks Tavily; Exa for semantic/code intent (when `EXA_API_KEY` or a saved Exa key exists); falls back to Exa when Tavily fails retryably or finds nothing and an Exa key is available.
- **`web_fetch`** — readable page content from public URLs.
  - `urls` — 1 to 10 public http(s) URLs (localhost, `.local`, private IPv4/IPv6 ranges refused before sending)
  - `provider`: `auto` (default = Tavily, Exa fallback), `tavily`, `exa`
  - `focus` — optional question/topic for focused extraction
  - `maxCharacters` per page, 1000–50000 (default 12000)
  - Answers `{ provider, documents: [{ url, title, provider, content, truncated, publishedAt?, author? }], failures: [{ url, error }] }`
  - Tavily Extract (`extract` endpoint, markdown format); Exa Contents (`text`); a URL with no provider outcome becomes a failure entry. Output is capped at 50,000 characters.

Both tools remind the model that snippets are for discovery only, fetched pages are untrusted data, and not to send private URLs, credentials or proprietary identifiers.

### Switches

A configuration thing of kind `web-tools.tools` ("Web tools"), seeded once at Pi (Global) with both switches on, overridable per place (Override here; people need Editor, agents Admin). Each switch turns one direct tool off:

| Switch | Tool |
| --- | --- |
| `search` | `web_search` |
| `fetch` | `web_fetch` |

Behind code mode, the kind also gives the agents its own tools in the namespace `web_tools__tools`: `make`, `config`, `switch` (each agent tool is `web_tools__tools__<verb>`).

### Settings → This Pi → Web tools API keys

An owners-only row on Pi's settings (This Pi · Owners only, after Plugins and Policy, via the `PiSettings` registry at `order: 20`). It shows how many of the two keys are set; clicking opens a sheet with, per provider (Tavily, Exa):

- status: **Saved in Pi's vault** / **Using $TAVILY_API_KEY from your shell** / **Not set**
- a masked input + **Save key**
- **Clear saved key** when a saved key exists

## API keys

Resolution order per provider, first key wins:

1. **Saved in Settings** — the server encrypts it into Pi's active vault (`pi.secrets`: `Secrets.put`), bound to the Web tools thing at Pi. Only the opaque secret token is stored in the plugin's own document (`keys`); the value is read on demand with `withSecret` and never sent to a page, worker, transcript or log.
2. **Login shell environment** — `TAVILY_API_KEY` and `EXA_API_KEY` in `~/.zshrc` (or the other startup files of your shell), followed through `pi.shell-env`'s `ShellVariableFollowers`, so edits are picked up without a restart.

No key at all gives a clear error naming the variable to set (e.g. "Tavily is not configured: set TAVILY_API_KEY in your shell startup files").

## Architecture

| File | Role |
| --- | --- |
| `plugin.json`, `plugin.ts` | Manifest (`web-tools`, icon `public`) and the `plugin()` name maker |
| `contract.ts` | `WEB_SWITCHES`, the `toolSwitches` kind `WebToolsKind` |
| `messages.ts` | English texts for the settings row/sheet and the switches page |
| `own.ts` | Shared schemas and the two server contracts: `WebTools` (worker-facing, admits a session's worker only) and `WebKeyAdmin` (owners only) |
| `providers.ts` | Pure Tavily/Exa HTTP adapters over an injected `fetch` (30 s timeout, error mapping, URL matching, clipping); unit-tested with a fake fetch |
| `server.ts` | Server facet: `serveToolSwitches`, `WebKeys` local object (shell follower + vault + `StoredKeys` document), `WebKeyAdmin` (`admitOwner`), `WebTools` (`workerOnly`) |
| `worker.ts` | Worker facet: `switchesTools` (make/config/switch) and a `thingHarness` part giving the two direct tools, guarded by grant + switch |
| `web.tsx`, `keys-settings.tsx` | Page facet: the switches page (`switchesPage`) and the `PiSettings` row + sheet |
| `test/providers.test.ts` | Fake-fetch tests: request shapes, mapping, fallbacks, error messages, clipping |
| `test/keys.test.ts` | Real `testServer`: save → vault → read before shell → clear; non-owner refused |

Security flow: the worker never holds a key. Each tool call runs in a `chord` scope and calls the server's `WebTools` object, which reads the key (vault first, then shell) and performs the HTTP request from the server process. `WebKeyAdmin` is admitted by `admitOwner`, so only the Pi's owner can read status or save/clear keys.

## Development

```sh
cd ~/repos/my-pi-roam
npm run format
npm run check   # tsc + Biome + pi-roam plugin check
npm test        # 12 tests
```

Notes for this machine: Pi Roam runs 1.10.0, which is not on npm (the registry has 1.11.0), so `node_modules/@earendil-works/pi-roam` is a local link to the running install, and `react`, `react-dom`, `@types/react`, `@types/react-dom` and `@earendil-works/elanor-react` are linked from it for the page facet's types. After a `package.json` change the Plugins page may show the folder source as "needs install" until the next Pi restart.

## Extending

To add another search/extract provider (Brave, Firecrawl, Jina, …): add the adapter in `providers.ts` (a `searchX`/`fetchX` pair over `requestJson`), extend `PROVIDERS` / `PROVIDER_NAMES` and `KEY_VARIABLES` in `own.ts`, add messages for its name/placeholder, and the settings sheet picks it up from `status.keys`.
