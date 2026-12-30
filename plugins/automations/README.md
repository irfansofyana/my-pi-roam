# Automations

Saved prompts on a schedule or webhook: start a new session or wake an existing one, with run history, tool guardrails and agent tools.

## What it adds

- **Automation** (`automations.automation`): a thing living in a place with a trigger (schedule: once, interval, fixed time on chosen weekdays, or 5-field cron in an IANA time zone; or webhook), a prompt, a target (new session in the place or an existing session), a tool policy (`read`, `standard`, `full`), a guardrail (`ask` or `deny`), limits, and a run history.
- **Automations app** (`automations.app`): the list of automations the reader may see, their recent runs, a page for each (a press on its row, with an arrow back to the list), a New automation button, the owner's Pause all switch, and a per-place Pause switch for place admins (not at Global, where Pause all covers it). Also a left-rail **Automations** entry.
- **Automation view**: enable/disable, Run now, Preview, next runs, webhook URL/secret, and the editor.
- **Global pause** (`automations.pause`): the one switch seeded in Pi; per-place pause is `automations.place-switches` (created on demand from the app by an admin). Manual Run now still works while paused.
- **Agent tools** (`automations.tools`, seeded as **Automation tools**): switches for `list`, `read`, `make`, `change`, `switch`, `run`, `runs`, `times`; agents cannot create webhook triggers or full-access automations.
- **Guardrail**: `read` runs allow only reading; `standard` runs allow normal work but destructive calls (recursive delete, hard reset, force push, destructive DB query, and similar) park for a person's approval or are denied; `full` skips the gate and is person-only.
- **Webhook endpoint**: `POST /x/automations/hook/<automation>` with token, HMAC-SHA256, Standard Webhooks, or local-only auth; filters, dedupe keys, coalescing windows, per-hour limits, and fenced untrusted payloads.
- **Reliability**: agent-made recurring schedules expire after 30 days unless a person edits/enables them; failures auto-pause after 3 in a row; stale runs reconcile lost worker reports from the session and desktop failure notices are best-effort (`AUTOMATIONS_NOTIFY=0` disables them).
- **Editor**: schedule/webhook fields, webhook filters, model picker, target, tool policy, guardrail and limits. Edits stay in the page until they are saved or discarded, so leaving the automation keeps them (a reload does not). Save keeps what someone else saved meanwhile, except in a field you changed too, and a wrong field says so under it. A session to wake is picked by name, and a setting shows only where it applies.

## Develop

```sh
npm run format
npm run check
npm test
```
