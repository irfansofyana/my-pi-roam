# Memory

Curated memory for the agents: durable notes and preferences they save across sessions, staged as drafts for a person to review and injected into the prompt as a compact frozen snapshot.

## What it adds

- **Memory stores** (`memory.memory`, seeded in Pi as **Memory**, additive): approved entries (`entries`), drafts waiting for review (`pending`), and two budgets in characters (`memoryLimit`, default 2,200; `userLimit`, default 1,375). Each entry is `{ id, target: "memory" | "user", type: "fact" | "preference" | "convention" | "lesson" | "correction", text, createdAt }`.
- **Memory tools** (`memory.tools`, an agent tools kind, override, seeded as **Memory tools**): switches `add`, `patch`, `remove`, `search`, `list` and `manage`, and the approval mode `review` (default: new entries become drafts), `auto` (saved directly) or `off` (no agent writes).
- **Prompt sections**: `memory` — a frozen snapshot per conversation of the entries of every store on the session's place chain, with usage headers; `memory_guidance` — when and how to save.
- **Review**: the store's Settings lists pending drafts with Approve/Reject, the entries with Delete, and the two budgets. A draft also asks for its review in the asking conversation and the Inbox: Approve or Reject there does the same as in Settings, and a refusal (no room left) shows on the card, which stays open. An agent's change to an approved entry, or its deletion, waits there too, shown as the old text and the new; one whose entry changed since can't be approved. A rejection is remembered (the last 50 of a store) with the reason given on the card: the agent that asks for the same again is refused with it, unless the person asks for it now (`again: true`).

## For agents

- `api("memory__tools")` lists the tools: `add`, `patch`, `remove`, `search`, `list`. `store` comes from `pi__things__workspace__things({ kind: "memory.memory" })`; leaving it out uses the nearest store.
- In `review` mode `add` stages a draft and asks for its review; approve or reject it on the card in the conversation, in the Inbox, or in Settings → Things → Memory.
- Content is scanned before acceptance: invisible/control characters, prompt-injection shapes, obvious secrets and exfiltration patterns are refused.

## For people

- **Settings → Agent tools → Memory tools**: per-place override (Override here), the switches, and the approval mode.
- **Settings → Things → Memory**: pending drafts, entries and the budgets.

## More

`docs/memory.md` in this repository.
