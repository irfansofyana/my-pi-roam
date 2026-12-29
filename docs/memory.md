# Memory

Curated memory for the agents: durable notes and preferences they save across sessions, staged as drafts for a person to review, injected into the prompt as a compact frozen snapshot.

## What it adds

- **Memory stores** (`memory.memory`, seeded in Pi as **Memory**, additive): approved `entries`, drafts waiting in `pending`, and two budgets in characters (`memoryLimit`, default 2,200; `userLimit`, default 1,375). An entry is `{ id, target: "memory" | "user", type: "fact" | "preference" | "convention" | "lesson" | "correction", text, createdAt }`.
- **Memory tools** (`memory.tools`, an agent tools kind, override, seeded as **Memory tools**): switches `add`, `patch`, `remove`, `search`, `list` and `manage`, and the approval mode `review` (default: new entries become drafts), `auto` (saved directly) or `off` (no agent writes).
- **Prompt sections**: `memory` — a frozen snapshot per conversation of the entries of every store on the session's place chain, with usage headers; `memory_guidance` — when and how to save.
- **Review**: the store's Settings lists pending drafts (Approve / Reject), the entries (Delete), and the two budgets. A draft also asks for its review in the asking conversation and the Inbox: Approve or Reject there does the same as in Settings, and a refusal (no room left) shows on the card, which stays open. An agent's change to an approved entry, or its deletion, waits there too, shown as the old text and the new; one whose entry changed since can't be approved. A rejection is remembered (the last 50 of a store) with the reason given on the card: the agent that asks for the same again is refused with it, unless the person asks for it now (`again: true`).

## How a save works

1. The agent calls `memory__tools__add({ text, target?, type?, store? })` in a Code Mode script (`api("memory__tools")` lists the tools).
2. `store` comes from `pi__things__workspace__things({ kind: "memory.memory" })`; leaving it out uses the nearest store on the place chain.
3. In `review` mode the entry is staged in the store's `pending` and a card in the conversation asks a person to approve or reject it; in `auto` mode it is added to `entries`; in `off` mode the call is refused. `patch` and `remove` change an entry by its id (`list` gives ids); in `review` mode a change to an approved entry waits for a person as well, and only a draft changes at once.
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
