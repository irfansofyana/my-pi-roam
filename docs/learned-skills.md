# Learned skills

Procedures the agents learn from sessions: SKILL.md-format records staged as drafts for a person to review, listed compactly in the prompt and loaded on demand.

## What it adds

- **Skills stores** (`learned-skills.skills`, seeded in Pi as **Learned skills**, additive): active skills (`active`), drafts awaiting review (`pending`), and two limits (`maxActive`, default 30; `indexLimit`, default 2,000 characters). A skill is `{ id, name, description, body, createdAt, replaces? }`: the body is SKILL.md-format Markdown (frontmatter name and description are stored in the fields; body sections `## When to Use`, `## Procedure`, `## Pitfalls`, `## Verification`). `replaces` marks a pending revision of an active skill.
- **Learned skills tools** (`learned-skills.tools`, an agent tools kind, override, seeded as **Learned skills tools**): switches `create`, `patch`, `view`, `list`, `remove` and `manage`, and the approval mode `review` (default), `auto` or `off`.
- **Prompt sections**: `learned_skills` — a frozen index per conversation of the active skills on the place chain (`- name: description`); `skills_guidance` — how to use the tools and what `/learn` means.
- **`/learn`** — the composer's `/` list offers `/learn` (inserting `/learn `); the agent treats `/learn <request>` as a request to compile a draft skill from the request, files it names, or the conversation.
- **Review** — the store's Settings lists pending drafts (Approve / Reject), active skills (Delete), and the limits. A draft also asks for its review in the asking conversation and the Inbox: Approve or Reject there does the same as in Settings, and a refusal (no room left) shows on the card, which stays open. An agent's change to an active skill, or its deletion, waits there too. A change is kept as edits and made on the skill as it is when it is approved, so approving several keeps them all; its card shows the lines that go and come, and one that no longer fits can't be approved. A rejection is remembered (the last 50 of a store) with the reason given on the card: a new skill of that name, or the same change, is refused with it unless asked for again (`again: true`).

## How a skill is saved

1. Natural language ("save how we did X as a skill") or `/learn …` leads the agent to `learned_skills__tools__create({ name, description, body })` in a Code Mode script.
2. Names are lowercase letters, digits, dots, dashes and underscores, unique among active skills and drafts; descriptions are at most 80 characters; bodies at most 24,000. The content scan runs on all three.
3. In `review` mode the skill is staged in `pending`; `patch({ skill, oldText, newText })` edits a draft in place or proposes a change to an active skill, as `remove` proposes its deletion. In `auto` mode `create`/`patch` apply directly. `off` refuses.
4. Approval applies a draft to `active`, enforcing `maxActive` and the index budget (`name.length + description.length + 4` per active skill). Overflow refuses and says how much to free or how many to delete.
5. `view({ skill })` loads one skill's full body; `list({})` gives ids, names, descriptions of active skills and drafts; `remove({ skill })` deletes a skill or draft.

## What stays separate

Manually installed skills are untouched: they remain `SKILL.md` files in `~/.config/pi/skills`, `~/.agents/skills`, project `.pi/skills` and so on, read by `pi.prompt` and listed in its own `skills` prompt section. Learned skills appear only in the `learned_skills` section and are stored as thing values in the Pi's `server/store.sqlite`. A future "promote to file" action can export an approved skill as a real `SKILL.md` into a skills folder.

## Where the data lives

Everything is a thing value kept by Pi's things layer in the Pi's `server/store.sqlite` — no plugin-owned database, no file the plugin writes.

## More

`plugins/learned-skills/README.md`; design background in `docs/memory-design.md`.
