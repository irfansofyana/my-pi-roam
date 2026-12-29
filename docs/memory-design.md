# Memory and learned skills: design

Two plugins in this repository give the agents persistent memory and procedures, modelled on Hermes Agent's default memory (curated prompt notes plus procedural skills), improved with Pi Roam's native things layer: place scoping, roles, drafts, review and bounded prompt cost.

## Decisions

- **Two plugins**: `memory` (declarative notes and preferences) and `learned-skills` (procedural skills in SKILL.md format).
- **Manual skills stay separate**: the files `pi.prompt` already reads (`~/.config/pi/skills`, project `.pi/skills`, …) are untouched.
- **Draft by default**: agent writes to both kinds land as drafts awaiting a person's review, with a notification; `review | auto | off` is set per place in the tools kind.
- **Frozen snapshot**: prompt sections render once per conversation and stay frozen (prompt-cache friendly); writes persist at once and tool answers show live state, and the next session picks up the change.
- **No custom storage**: everything is a thing value kept by the things layer in the Pi's `server/store.sqlite` — no plugin database, no file the plugin writes, no extra dependency.
- **Agent recall deferred**: cross-session search by an agent is not built yet; the design reserves a `recall` tool later (an agent-facing extension of `pi.search`, or a plugin-owned index). This first version relies on curated memory and learned skills.

## Shape

| Plugin | Store kind (seed) | Tools kind (seed) | Prompt sections |
|---|---|---|---|
| `memory` | `memory.memory` ("Memory"): `entries`, `pending`, `memoryLimit` 2,200, `userLimit` 1,375 | `memory.tools` ("Memory tools"): switches `add, patch, remove, search, list, manage`; `approval` | `memory`, `memory_guidance` |
| `learned-skills` | `learned-skills.skills` ("Learned skills"): `active`, `pending`, `maxActive` 30, `indexLimit` 2,000 | `learned-skills.tools` ("Learned skills tools"): switches `create, patch, view, list, remove, manage`; `approval` | `learned_skills`, `skills_guidance` |

- Stores are additive along the place chain (Global → workspace → session); a store is a thing, its entries/drafts/limits are its value.
- Tools kinds implement `AgentTools`, are `override` kinds (one in effect per place), seeded in Pi, shown in Settings → Agent tools.
- Tools run behind Code Mode (`memory__tools__*`, `learned_skills__tools__*`), one verb each, guarded on every call by the nearest thing in effect, its grant, its switch and the approval mode.
- A write in `review` mode stages a draft and asks for its review in the asking conversation and the Inbox; the person approves or rejects it there or in the store's Settings page (Settings → Things → Memory / Learned skills).
- Server-side checks on every write: content scan (invisible/control characters, prompt-injection shapes, obvious secrets/exfiltration), duplicate detection, character budgets and skill quotas.
- The content scan lives in each plugin's `guard.ts`; ids use `uuidv7()`; timestamps use `epochNow()`.

## Known limits / next steps

- **Phase 3 candidates**: idle-session background review that drafts memories/skills into the same pending inbox; usage tracking and stale/archive maintenance; "promote to file" for learned skills; `/remember` for memory.
- **Phase 4**: agent recall (cross-session search) — the hard part is the access policy (same-workspace sessions, Private sessions excluded), not the index.
