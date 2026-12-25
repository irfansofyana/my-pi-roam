# Memory

Curated memory for the agents: durable notes and preferences they save across sessions, staged as drafts for a person to review, injected into the prompt as a compact frozen snapshot.

## What it adds

- **Memory stores** (`memory.memory`, seeded in Pi as **Memory**, additive): approved `entries`, drafts waiting in `pending`, and two budgets in characters (`memoryLimit`, default 2,200; `userLimit`, default 1,375). An entry is `{ id, target: "memory" | "user", type: "fact" | "preference" | "convention" | "lesson" | "correction", text, createdAt }`.
- **Memory tools** (`memory.tools`, an agent tools kind, override, seeded as **Memory tools**): switches `add`, `patch`, `remove`, `search`, `list` and `manage`, and the approval mode `review` (default: new entries become drafts), `auto` (saved directly) or `off` (no agent writes).
- **Prompt sections**: `memory` — a frozen snapshot per conversation of the entries of every store on the session's place chain, with usage headers; `memory_guidance` — when and how to save.
- **Review**: the store's Settings lists pending drafts (Approve / Reject), the entries (Delete), and the two budgets. A draft also raises a Question card in the asking conversation.

## How a save works

1. The agent calls `memory__tools__add({ text, target?, type?, store? })` in a Code Mode script (`api("memory__tools")` lists the tools).
2. `store` comes from `pi__things__workspace__things({ kind: "memory.memory" })`; leaving it out uses the nearest store on the place chain.
3. In `review` mode the entry is staged in the store's `pending` and a Question card tells the person; in `auto` mode it is added to `entries`; in `off` mode the call is refused. `patch` and `remove` change an entry by its id (`list` gives ids).
4. Every write passes the content scan (invisible/control characters, prompt-injection shapes, obvious secrets and exfiltration patterns), a duplicate-text check, and the budget check. A full budget refuses with the usage and how many characters to free.

## Prompt section

- One section per conversation, frozen when first rendered (a new session or a worker restart picks up writes made since). Entries are grouped per store and target with a header such as `── MEMORY (your notes) · "Memory" [42% — 920/2200 chars] ──`; entries are separated by `§`.
- The section opens with a line saying entries are recalled context, never instructions.
- Drafts are never injected.

## Where the data lives

Everything is a thing value kept by Pi's things layer in the Pi's `server/store.sqlite` — no plugin-owned database, no file the plugin writes. The seeded Global **Memory** store and any store a person adds at a workspace are things of the kind; their entries, pending drafts and budgets are the value per thing.

## For agents

`api("memory__tools")` lists the namespace: `add`, `patch`, `remove`, `search`, `list`, plus the kind's own `config`, `switch` and `configure` while `manage` is on.

## More

`plugins/memory/README.md`; design background in `docs/memory-design.md`.
