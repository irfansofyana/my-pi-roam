# Learned skills

Procedures the agents learn from sessions: SKILL.md-format records staged as drafts for a person to review, listed compactly in the prompt and loaded on demand.

## What it adds

- **Skills stores** (`learned-skills.skills`, seeded in Pi as **Learned skills**, additive): active skills (`active`), drafts awaiting review (`pending`), and two limits (`maxActive`, default 30; `indexLimit`, default 2,000 characters). Each skill is `{ id, name, description, body, createdAt, replaces? }` — the body is SKILL.md-format Markdown (When to Use, Procedure, Pitfalls, Verification); `replaces` marks a pending revision of an active skill.
- **Learned skills tools** (`learned-skills.tools`, an agent tools kind, override, seeded as **Learned skills tools**): switches `create`, `patch`, `view`, `list`, `remove` and `manage`, and the approval mode `review` (default: new skills and revisions become drafts), `auto` (saved directly) or `off` (no agent writes).
- **Prompt sections**: `learned_skills` — a frozen index per conversation of the active skills on the place chain (name and description only); `skills_guidance` — how to use the tools and what `/learn` means.
- **`/learn`** — the composer's `/` list offers `/learn`; the agent treats `/learn <request>` as a request to compile a draft skill from the request, files it names, or the conversation.
- **Review** — the store's Settings lists pending drafts with Approve/Reject, active skills with Delete, and the limits. A draft also asks for its review in the asking conversation and the Inbox: Approve or Reject there does the same as in Settings, and a refusal (no room left) shows on the card, which stays open. An agent's change to an active skill, or its deletion, waits there too. A change is kept as edits and made on the skill as it is when it is approved, so approving several keeps them all; its card shows the lines that go and come, and one that no longer fits can't be approved. A rejection is remembered (the last 50 of a store) with the reason given on the card: a new skill of that name, or the same change, is refused with it unless asked for again (`again: true`).

## For agents

- `api("learned_skills__tools")` lists the tools: `create`, `patch`, `view`, `list`, `remove`. `store` comes from `pi__things__workspace__things({ kind: "learned-skills.skills" })`; leave it out to use the nearest store or search the place chain.
- Manual skills in `~/.config/pi/skills` and project `.pi/skills` (read by `pi.prompt`) stay separate and unchanged; these learned skills live in Pi's store.
- Content is scanned before acceptance: invisible/control characters, prompt-injection shapes, obvious secrets and exfiltration patterns are refused.

## For people

- **Settings → Agent tools → Learned skills tools**: per-place override, the switches, and the approval mode.
- **Settings → Things → Learned skills**: pending drafts, active skills, and the limits.

## More

`docs/learned-skills.md` in this repository.
