# Artifacts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `plugins/artifacts/`: agent-made pages kept as project things, opened beside the chat, edited inline or as source, and shared through the Pi's own sign-in with no external host.

**Architecture:** One thing kind (`artifacts__page`) whose source is a plugin text and whose revisions live in a Durable table modeled on `plugins/kanban/store.ts`. The web facet gives the kind a project page (list plus page view), a `SessionParts` side pane for one page beside a chat, and a tool card that opens it. Sharing is a state field on the page plus a standalone view of the same thing at its own route, gated by that field.

**Tech Stack:** TypeScript, `@earendil-works/pi-roam/v1` (kind, text, store, facets), React with `elanor-react`, `node --test` through `/v1/testing`.

**Spec:** `docs/artifacts-requirements.md`

## Global Constraints

- Source cap: 4 MiB. Rendered page cap: 23 MiB. Refused, never truncated.
- Revisions kept: 20 per page, oldest dropped.
- Sandbox: the built-in `pi.html-widgets` frame attributes, never `allow-same-origin` with `allow-scripts`. No network in the frame: `default-src 'none'`, inline styles and scripts only.
- No new runtime dependency.
- Naming: plugin `artifacts`, kind `artifacts__page`, tools behind code mode, parts that do not repeat the plugin word (`artifacts__page` is the only double).
- Everything runs in `~/repos/my-pi-roam` on `main`; the user's Pi Roam agent also edits that tree, so `git status` before every commit and stage only the named files.

## Review Focus

- A page whose source is malformed HTML: the pane renders what the browser can and the source editor still opens; nothing throws.
- A 4 MiB source over the cap: refused with the limit named, the draft kept, no partial write.
- Two saves in one second, one by hand and one by an agent: the later is refused against a moved version, both texts survive.
- Share off while the link is open in another tab: that tab says "not shared" on next load, never a blank page or a 500.
- A page deleted while its pane is open: the pane closes with a note instead of erroring.

---

## Roadmap

Six milestones. Each ends at something you can apply and look at, so a bad idea shows up before three days are spent.

| Milestone | Tasks | What you can do when it lands | Gate before moving on |
| --- | --- | --- | --- |
| M0 Groundwork (half day) | 1 | The plugin loads, the page kind exists, `npm run check` is green | Plugins page lists Artifacts |
| M1 Store (half day) | 2, 3 | Source, 20 revisions, stale-save refusal, share state with a stable slug | server tests green |
| M2 Surfaces (one day) | 4, 4b | Pane beside the chat, the project page, the rail section and the library | apply and click through on the desktop |
| M3 Editing (half day) | 5, 6 | Inline text editing, source editor, debounced drafts | an edit survives a reload |
| M4 Share (half day) | 7 | The link opens on the phone, full screen, signed in | open it on the phone |
| M5 Finish (half day) | 8, 9 | Prompt section (auto-trigger), restore, download, docs, live smoke | `npm run check && npm test && npm run test:page` green |

M2 is the first moment worth applying to the live Pi. Everything before it is covered by server tests only.

**One gate before M0:** the checkout must be quiet, because `package.json` and `README.md` are shared with your kanban agent. Either wait for it to commit, or I work in a `git worktree` on a branch and you merge `plugins/artifacts/` plus those two lines afterwards.

---

### Task 1: Plugin skeleton and wiring

**Files:**
- Create: `plugins/artifacts/plugin.json`, `plugins/artifacts/plugin.ts`, `plugins/artifacts/messages.ts`, `plugins/artifacts/contract.ts`
- Modify: `package.json` (exports), `README.md` (plugin row)
- Test: `plugins/artifacts/test/smoke.test.ts`

**Interfaces:**
- Produces: `artifactsPlugin` (from `plugin.ts`), `PageKind`, `PageId`, `PageView` (from `contract.ts`).

- [ ] **Step 1: Write `plugin.json`**

```json
{
	"$schema": "https://pi.dev/schemas/pi-roam-plugin.schema.json",
	"name": "artifacts",
	"version": "0.1.0",
	"title": "Artifacts",
	"description": "Pages the agents make: opened beside the chat, edited in place, kept in the project, shared through the Pi's own sign-in.",
	"icon": "web_asset",
	"requires": ["pi.harness"]
}
```

- [ ] **Step 2: Write `plugin.ts`**

```ts
import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names (`artifacts.<short>`). */
export const artifactsPlugin = plugin("artifacts");
```

- [ ] **Step 3: Declare the kind in `contract.ts` with no methods yet**

```ts
import { type IdOf, method, nul, obj, opt, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { artifactsPlugin } from "./plugin.ts";

export const SOURCE_BYTES_MAX = 4 * 1024 * 1024;
export const REVISIONS_MAX = 20;

export const PageSource = str({ max: SOURCE_BYTES_MAX });

export const PageKind = artifactsPlugin.thing("page", {
	version: 1,
	make: { atLeast: participant },
	state: {},
	methods: {},
	events: {},
	ticks: {
		read: { label: "Read the page", gives: [], atLeast: viewer },
		write: { label: "Change the page", gives: [], atLeast: participant },
	},
	input: obj({ source: opt(PageSource) }),
});

export type PageId = IdOf<typeof PageKind>;
export const PageId = str<PageId>();
```

- [ ] **Step 4: Write the failing smoke test**

```ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { PageKind, SOURCE_BYTES_MAX, REVISIONS_MAX } from "../contract.ts";

it("names the plugin's kind and limits", () => {
	assert.equal(PageKind.name, "artifacts.page");
	assert.equal(SOURCE_BYTES_MAX, 4194304);
	assert.equal(REVISIONS_MAX, 20);
});
```

- [ ] **Step 5: Run it to see it fail**

Run: `npm test -- --test-name-pattern="names the plugin's kind"`
Expected: FAIL, cannot resolve `../contract.ts`.

- [ ] **Step 6: Add the contract to `package.json` exports and the README row**

`package.json`, inside `exports`, after the kanban line:

```json
"./artifacts/contract": "./plugins/artifacts/contract.ts"
```

`README.md`, after the Kanban row:

```markdown
| [Artifacts](docs/artifacts.md) | `artifacts` | Pages the agents make: opened beside the chat, edited in place, kept in the project, shared through the Pi's own sign-in | [`plugins/artifacts/`](plugins/artifacts/) |
```

- [ ] **Step 7: Run the checks**

Run: `npm run check && npm test`
Expected: PASS, and `pi-roam plugin check` has no warning naming `artifacts`.

- [ ] **Step 8: Commit**

```bash
git add plugins/artifacts/plugin.json plugins/artifacts/plugin.ts plugins/artifacts/contract.ts plugins/artifacts/test/smoke.test.ts package.json README.md
git commit -m "Add the artifacts plugin skeleton and its page kind"
```

---

### Task 2: Source, revisions and the stale-save refusal

**Files:**
- Create: `plugins/artifacts/store.ts`, `plugins/artifacts/server.ts`
- Modify: `plugins/artifacts/contract.ts` (methods `read`, `write`, `revisions`)
- Test: `plugins/artifacts/test/server.test.ts`

**Interfaces:**
- Consumes: `PageKind`, `PageSource`, `REVISIONS_MAX` from Task 1.
- Produces: `store.ts` exporting `Revisions` with `append(page, revision, ctx)`, `list(page, ctx)`, `prune(page, keep, ctx)`; `server.ts` default facet implementing `read()`, `write({ source, expectedVersion? })` and `revisions()`.

- [ ] **Step 1: Model `store.ts` on `plugins/kanban/store.ts`**

Same shape as the kanban store: a Durable table per plugin namespace, typed rows, no raw SQL in the facet. Table name `artifacts.store:artifacts.revisions`, columns: `page`, `version`, `at`, `author`, `source`.

```ts
export type Revision = { readonly page: string; readonly version: number; readonly at: number; readonly author: string; readonly source: string };
```

- [ ] **Step 2: Write the failing server test**

```ts
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, refused } from "@earendil-works/pi-roam/v1/testing";
import { PageKind } from "../contract.ts";
import { artifactsPlugin } from "../plugin.ts";
import server from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
let k: KindServer<typeof PageKind>;
beforeEach(async () => {
	k = await kindServer({ name: artifactsPlugin.name, root: ROOT, server }, PageKind, context);
});
afterEach(async () => {
	await k.close();
});

describe("page source", () => {
	it("starts from the make's source and writes a revision per save", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>Week</h1>" });
		await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			assert.deepEqual(await ref.read!({}, ctx), { source: "<h1>Week</h1>", version: 1 });
			const saved = await ref.write!({ source: "<h1>Week 2</h1>", expectedVersion: 1 }, ctx);
			assert.equal(saved.version, 2);
			const list = await ref.revisions!({}, ctx);
			assert.deepEqual(list.map((r) => r.version), [1, 2]);
		});
	});

	it("refuses a write against a moved version", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>Week</h1>" });
		await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			await ref.write!({ source: "<h1>Two</h1>", expectedVersion: 1 }, ctx);
			await refused(() => ref.write!({ source: "<h1>Stale</h1>", expectedVersion: 1 }, ctx), /version 2/);
		});
	});

	it("refuses a source over the cap and keeps the page as it was", async () => {
		const ann = await k.person("Ann");
		const page = await k.thingIn(k.pi, "Week", { source: "<h1>Week</h1>" });
		await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, page, async (ref, ctx) => {
			await refused(() => ref.write!({ source: "x".repeat(4 * 1024 * 1024 + 1) }, ctx), /4 MiB/);
			assert.equal((await ref.read!({}, ctx)).version, 1);
		});
	});
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `npm test -- --test-name-pattern="page source"`
Expected: FAIL, `ref.read` undefined.

- [ ] **Step 4: Implement the facet**

Add to `contract.ts`:

```ts
read: method(obj({}), obj({ source: str(), version: str() })),
write: method(obj({ source: PageSource, expectedVersion: opt(str()) }), obj({ version: str() })),
revisions: method(obj({}), arr(obj({ version: str(), at: str(), author: str(), source: str() }))),
```

`server.ts` uses `thingServer(host, PageKind, { implement })` like `plugins/mermaid-studio/server.ts`, and on each `write`: read the newest version, refuse when `expectedVersion` is given and differs (the refusal names the current version), append the revision, prune to `REVISIONS_MAX`, return the new version. Version is a monotonic integer kept per page.

- [ ] **Step 5: Run the tests**

Run: `npm test -- --test-name-pattern="page source"`
Expected: PASS, three tests.

- [ ] **Step 6: Commit**

```bash
git add plugins/artifacts/contract.ts plugins/artifacts/server.ts plugins/artifacts/store.ts plugins/artifacts/test/server.test.ts
git commit -m "Store artifact page source with revisions and a stale-save refusal"
```

---

### Task 3: Share state, slug and pin

**Files:**
- Modify: `plugins/artifacts/contract.ts`, `plugins/artifacts/server.ts`
- Test: `plugins/artifacts/test/share.test.ts`

**Interfaces:**
- Produces: `publish({ pin })` returning `{ slug }`, `unpublish()`, `shareState()` returning `{ on, slug, pin }`. Slug is 12 lowercase base32 characters, generated once and stored on the page.

- [ ] **Step 1: Write the failing test**

```ts
it("publishes once with a stable slug, switches the pin, and keeps it across unpublish", async () => {
	const ann = await k.person("Ann");
	const page = await k.thingIn(k.pi, "Week", { source: "<h1>Week</h1>" });
	await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
	await k.holding(ann, k.pi, page, async (ref, ctx) => {
		assert.deepEqual(await ref.shareState!({}, ctx), { on: false, slug: null, pin: null });
		const first = await ref.publish!({ pin: "latest" }, ctx);
		assert.match(first.slug, /^[a-z2-7]{12}$/);
		await ref.unpublish!({}, ctx);
		assert.equal((await ref.shareState!({}, ctx)).on, false);
		const again = await ref.publish!({ pin: "latest" }, ctx);
		assert.equal(again.slug, first.slug);
	});
});

it("refuses a pin naming a version that does not exist", async () => {
	const ann = await k.person("Ann");
	const page = await k.thingIn(k.pi, "Week", { source: "<h1>Week</h1>" });
	await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
	await k.holding(ann, k.pi, page, async (ref, ctx) => {
		await refused(() => ref.publish!({ pin: 7 }, ctx), /version 7/);
	});
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npm test -- --test-name-pattern="publishes once"`
Expected: FAIL, `ref.publish` undefined.

- [ ] **Step 3: Implement**

State on the page: `share: { on: boolean, slug: string | null, pin: "latest" | number | null }`. Slug uses `crypto.getRandomValues` over a 20-character base32 alphabet, retried until unique within the store. `publish` sets `on: true`, generates the slug only when there is none, validates a numeric pin against `revisions()`, and returns the slug. `unpublish` sets `on: false` and keeps the slug. Publishing needs `participant`; reading `shareState` needs `viewer`.

- [ ] **Step 4: Run the tests**

Run: `npm test -- --test-name-pattern="share"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add plugins/artifacts/contract.ts plugins/artifacts/server.ts plugins/artifacts/test/share.test.ts
git commit -m "Share artifact pages by a stable slug and a version pin"
```

---

### Task 4: The project page and the pane beside the chat

**Files:**
- Create: `plugins/artifacts/contract.web.ts`, `plugins/artifacts/web.tsx`, `plugins/artifacts/page-view.tsx`, `plugins/artifacts/page-list.tsx`, `plugins/artifacts/side-pane.tsx`, `plugins/artifacts/tool-card.tsx`, `plugins/artifacts/artifacts.module.css`

**Interfaces:**
- Consumes: `PageKind`, `PageId` (Task 1); `read`, `write`, `revisions`, `shareState` (Tasks 2 and 3).
- Produces: `artifactsWeb = plugin("artifacts")`, `PagePane = artifactsWeb.sidePart<PageId | undefined>("pane")`, `pagePaneRoute: RouteShape<PageId | undefined>`.

- [ ] **Step 1: `contract.web.ts`, mirroring `plugins/mermaid-studio/contract.web.ts`**

```ts
import { plugin, type RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { PageId } from "./contract.ts";

export const artifactsWeb = plugin("artifacts");
export const PagePane = artifactsWeb.sidePart<PageId | undefined>("pane");
export const pagePaneRoute: RouteShape<PageId | undefined> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: undefined, inner: [] };
		return segments.length === 1 ? { value: segments[0] as PageId, inner: [] } : undefined;
	},
	format: (page) => (page === undefined ? [] : [page]),
};
```

- [ ] **Step 2: `web.tsx`, copying the shape of `plugins/mermaid-studio/web.tsx`**

`thingPage(self, PageKind, { title, icon, views: [{ id: PageView, area: "main", component: PageScreen, read: [], keepMounted: true }] })`, then `self.contribute(SessionParts, [sidePart({ token: PagePane, title: messages.message("paneTitle"), icon, component: SidePaneView, route: pagePaneRoute, keepMounted: true })])`, then `toolCard(self, WRITE_TOOL, PageCard)`, then `self.contribute(Translations, messages.translations)`.

- [ ] **Step 3: `page-list.tsx` and `page-view.tsx`**

List: `useThings(PageKind)` rows newest first, title, who saved last, when, share state; a New button behind `mayMake`. Page: header with title, version picker over `revisions()`, Share, Open in a tab; body a sandboxed frame (`srcDoc`) with the same attribute set as the built-in frame.

- [ ] **Step 4: `side-pane.tsx`**

Header and body as in the page view, but narrower, and the `SidePartProps` piece selects the page; without a piece it renders the list.

- [ ] **Step 5: Page test for the pane**

```tsx
it("opens the page's pane with its piece and keeps it mounted", async () => {
	const { screen } = await renderPage(PageKind, { path: "/pane/<page-id>" });
	assert.ok(await screen.findByRole("heading", { name: "Week" }));
});
```

Run: `npm run test:page -- --test-name-pattern="opens the page's pane"`
Expected: PASS after Step 6.

- [ ] **Step 6: Run check, tests and the page suite**

Run: `npm run check && npm test && npm run test:page`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add plugins/artifacts/
git commit -m "Open artifact pages beside the chat"
```

---

### Task 4b: The rail section and the library

Added after the spec review (R35 to R38). Builds on Task 4's list components.

**Files:**
- Create: `plugins/artifacts/rail.tsx`, `plugins/artifacts/library.tsx`, `plugins/artifacts/library-route.ts`
- Modify: `plugins/artifacts/web.tsx`, `plugins/artifacts/messages.ts`
- Test: `plugins/artifacts/test/library.test.tsx`

**Interfaces:**
- Consumes: `PageKind` (Task 1), `page-list.tsx` and `page-view.tsx` (Task 4), `shareState` (Task 3).
- Produces: `LIBRARY_RAIL_SECTION` (a `CodingRailSections` entry) and `LibraryRoute: RouteShape<undefined>`.

- [ ] **Step 1: Read the deleted template**

Run: `git show dccf0f3^:plugins/mermaid-studio/rail.tsx`
That file contributed a section through `CodingRailSections` from `@earendil-works/pi-roam/v1/web/coding`; it was removed in `dccf0f3`. Mirror its shape, not its content.

- [ ] **Step 2: Write the failing page test**

```tsx
it("lists pages across places in the library route", async () => {
	const { screen } = await renderPage(PageKind, { path: "/library" });
	assert.ok(await screen.findByRole("heading", { name: "Artifacts" }));
	assert.ok(await screen.findByText("Deploy failures by service"));
	assert.ok(await screen.findByText("Global"));
});
```

Run: `npm run test:page -- --test-name-pattern="lists pages across places"`
Expected: FAIL, no route at `/library`.

- [ ] **Step 3: Implement `library.tsx` and `library-route.ts`**

The library is the project list without a project: `useThings(PageKind)` across every place the person can read, newest first, with title, place name, version count, last save, share badge, a search over titles, a place filter and New. `LibraryRoute` parses no segments below `/library`.

- [ ] **Step 4: Contribute the rail section in `rail.tsx` and register both in `web.tsx`**

```ts
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
// ...
self.contribute(CodingRailSections, [LIBRARY_RAIL_SECTION]);
```

The section's title is "Artifacts", its body reuses `library.tsx` in compact form, and choosing a row opens the page in the main area, or in the pane when a session is open.

- [ ] **Step 5: Tests green**

Run: `npm run check && npm test && npm run test:page`
Expected: PASS, including the rail entry and the route at 390 px.

- [ ] **Step 6: Commit**

```bash
git add plugins/artifacts/
git commit -m "Add the Artifacts rail section and the library page"
```

---

### Task 5: Inline text editing

**Files:**
- Create: `plugins/artifacts/inline-edit.ts`, `plugins/artifacts/inline-bridge.ts`
- Modify: `plugins/artifacts/page-view.tsx`, `plugins/artifacts/side-pane.tsx`
- Test: `plugins/artifacts/test/inline-edit.test.ts`

**Interfaces:**
- Produces: `mapTextNode(source: string, path: number[], text: string): { source: string } | { refused: string }`.

- [ ] **Step 1: Write the failing unit test**

```ts
it("writes a text node back at its path", () => {
	const out = mapTextNode("<div><h1>Old</h1><p>Body</p></div>", [0, 0], "New");
	assert.deepEqual(out, { source: "<div><h1>New</h1><p>Body</p></div>" });
});

it("refuses a path that does not resolve to a text node", () => {
	const out = mapTextNode("<div><h1>Old</h1></div>", [3, 9], "New");
	assert.match((out as { refused: string }).refused, /cannot place/);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npm test -- --test-name-pattern="writes a text node back"`
Expected: FAIL, `mapTextNode` not defined.

- [ ] **Step 3: Implement `inline-edit.ts`**

Parse the source with `DOMParser` (available in the page tests' jsdom and in the frame), walk child-element indexes along `path`, require the target to be a text node's parent slot, replace only that text, serialize back with `XMLSerializer`. Any mismatch returns `{ refused }` naming the reason. Never restructure.

- [ ] **Step 4: Wire the bridge**

`inline-bridge.ts` posts `{ path, text }` messages from inside the frame to the host, following the message plumbing in `plugins/html-widgets/state-bridge.ts`; the host calls `mapTextNode` and saves through `write({ source, expectedVersion })`. On `refused`, the frame restores the old text and shows the reason.

- [ ] **Step 5: Tests green, then the page test**

Run: `npm test -- --test-name-pattern="text node" && npm run test:page`
Expected: PASS. Add a page test that types into a heading and asserts one new revision.

- [ ] **Step 6: Commit**

```bash
git add plugins/artifacts/
git commit -m "Edit an artifact's text in place"
```

---

### Task 6: Source editor and drafts

**Files:**
- Create: `plugins/artifacts/source-editor.tsx`, `plugins/artifacts/draft.ts`
- Modify: `plugins/artifacts/page-view.tsx`, `plugins/artifacts/side-pane.tsx`
- Test: `plugins/artifacts/test/draft.test.ts`

**Interfaces:**
- Produces: `flushDraft(draft, save): Promise<void>` and `draftReducer` with `{ type: "type" | "save" | "leave", at }`.

- [ ] **Step 1: Write the failing test**

```ts
it("saves 2 seconds after the last keystroke, not on every key", async () => {
	const saves: string[] = [];
	const d = draftState({ source: "", expectedVersion: 1 });
	d.type("<h1>A</h1>", 0);
	d.type("<h1>AB</h1>", 500);
	await d.idle(2000, async (source) => saves.push(source));
	assert.deepEqual(saves, ["<h1>AB</h1>"]);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npm test -- --test-name-pattern="2 seconds after"`
Expected: FAIL, `draftState` not defined.

- [ ] **Step 3: Implement `draft.ts` and `source-editor.tsx`**

Draft keeps `{ source, expectedVersion, dirty }`; a 2 s idle timer, a Save button and leaving the editor each flush once. `source-editor.tsx` renders a textarea or code editor over the source beside a live preview frame; it never renders the source into the preview frame without the sandbox.

- [ ] **Step 4: Tests green**

Run: `npm test && npm run test:page`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add plugins/artifacts/
git commit -m "Edit an artifact's source with a debounced draft"
```

---

### Task 7: The shared view

**Files:**
- Create: `plugins/artifacts/shared-view.tsx`, `plugins/artifacts/shared-route.ts`
- Modify: `plugins/artifacts/web.tsx`, `plugins/artifacts/messages.ts`
- Test: `plugins/artifacts/test/shared-route.test.ts`

**Interfaces:**
- Produces: `SharedPageRoute: RouteShape<string>` parsing one slug, and `SharedPage` rendering the pinned or newest version, chrome-free, phone-first.

- [ ] **Step 1: Write the failing route test**

```ts
it("parses one slug and nothing below it", () => {
	assert.deepEqual(SharedPageRoute.parse(["abcdefgh2345"]), { value: "abcdefgh2345", inner: [] });
	assert.equal(SharedPageRoute.parse([]), undefined);
	assert.equal(SharedPageRoute.parse(["a", "b"]), undefined);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npm test -- --test-name-pattern="parses one slug"`
Expected: FAIL, `SharedPageRoute` not defined.

- [ ] **Step 3: Implement the view**

Resolve the slug through the store, not through the person's page list: `on: false` renders the "not shared" screen with 200, a missing slug the same screen, a pin `latest` renders the newest revision and a numeric pin that revision. Layout is one column, `max-width: 100%`, `viewport` meta respected, no chat chrome.

- [ ] **Step 4: Register the route in `web.tsx`**

Register the shared route in the same web facet, beside the kind's page, with no `SessionParts` contribution.

- [ ] **Step 5: Tests green**

Run: `npm test && npm run test:page`
Expected: PASS, and the phone-width layout renders in the page test at 390 px.

- [ ] **Step 6: Commit**

```bash
git add plugins/artifacts/
git commit -m "Serve a shared artifact page at its own route"
```

---

### Task 8: Triggering, restore and download

Added after the spec review (R27 to R32). Independent of Task 7.

**Files:**
- Create: `plugins/artifacts/prompt.ts`, `plugins/artifacts/download.ts`
- Modify: `plugins/artifacts/worker.ts`, `plugins/artifacts/contract.ts`, `plugins/artifacts/server.ts`, `plugins/artifacts/page-view.tsx`, `plugins/artifacts/side-pane.tsx`
- Test: `plugins/artifacts/test/prompt.test.ts`, `plugins/artifacts/test/restore.test.ts`, `plugins/artifacts/test/download.test.ts`

**Interfaces:**
- Consumes: `PageKind`, `read`, `write`, `revisions` (Tasks 1 and 2).
- Produces: `PROMPT_SECTION` (a string), `restore({ version })` returning `{ version }` like `write`, and `downloadName(page: { title: string }): string`.

- [ ] **Step 1: Write the failing tests**

```ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { PROMPT_SECTION } from "../prompt.ts";
import { downloadName } from "../download.ts";

it("tells the agent when to make a page and to keep it lean", () => {
	assert.match(PROMPT_SECTION, /15 lines/);
	assert.match(PROMPT_SECTION, /make/);
	assert.match(PROMPT_SECTION, /SVG/);
});

it("names the download after the page", () => {
	assert.equal(downloadName({ title: "Deploy failures by service" }), "deploy-failures-by-service.html");
});
```

```ts
it("restores an old version as a new one", async () => {
	const ann = await k.person("Ann");
	const page = await k.thingIn(k.pi, "Week", { source: "<h1>One</h1>" });
	await k.role(k.pi, page, { kind: "person", person: ann.person }, "participant");
	await k.holding(ann, k.pi, page, async (ref, ctx) => {
		await ref.write!({ source: "<h1>Two</h1>", expectedVersion: 1 }, ctx);
		const back = await ref.restore!({ version: 1 }, ctx);
		assert.equal(back.version, 3);
		assert.deepEqual(await ref.read!({}, ctx), { source: "<h1>One</h1>", version: 3 });
		assert.deepEqual((await ref.revisions!({}, ctx)).map((r) => r.version), [1, 2, 3]);
	});
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `npm test -- --test-name-pattern="make a page|download|restores an old version"`
Expected: FAIL, `PROMPT_SECTION`, `downloadName` and `ref.restore` undefined.

- [ ] **Step 3: Implement the prompt section**

`prompt.ts` exports the text, and `worker.ts` contributes it the way `plugins/todos/worker.ts` contributes its own section. The text carries the trigger, the roughly 15 line bar, "call make", and the lean rule (CSS and SVG, no embedded photos, data summarized).

- [ ] **Step 4: Implement `restore` and the download**

`restore({ version })` reads that revision's source and calls the same append path `write` uses, so history only grows. `download.ts` builds one Blob from the source with the sandbox meta, and `downloadName` slugs the title to `<slug>.html`. Both the pane and the page view get a Download item beside Share.

- [ ] **Step 5: Tests green**

Run: `npm test && npm run test:page`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add plugins/artifacts/
git commit -m "Trigger pages from the prompt, restore a version, download one file"
```

---

### Task 9: Docs and the full gate

**Files:**
- Create: `plugins/artifacts/README.md`, `docs/artifacts.md`
- Modify: `docs/artifacts-requirements.md` (status line only)

- [ ] **Step 1: `plugins/artifacts/README.md`**

What the plugin is, the kind and its methods, the pane token and route, the tools, the share rules, the limits (4 MiB, 23 MiB, 20 revisions), and how to apply it.

- [ ] **Step 2: `docs/artifacts.md`**

The user-facing page in the style of `docs/todos.md`: what it shows, how it works, files.

- [ ] **Step 3: Run the whole gate**

Run: `npm run check && npm test && npm run test:page`
Expected: PASS, no biome warnings in `plugins/artifacts/`.

- [ ] **Step 4: Apply and smoke it in the live Pi**

From a Pi Roam session: `pi__control__plugins__apply`, then in a session ask for a small page and open it beside the chat. Confirm the pane, one inline edit, one source edit, publish, and the link on the phone.

- [ ] **Step 5: Commit**

```bash
git add plugins/artifacts/README.md docs/artifacts.md docs/artifacts-requirements.md
git commit -m "Document the artifacts plugin"
```
