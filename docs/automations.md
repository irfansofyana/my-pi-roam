# Automations

Saved prompts on a schedule or webhook: start a new session or wake one, with run history, guardrails and agent tools. It ships as the `automations` plugin and works without Threads; Threads integration is Batch 2.

## What it adds

- **Automation** (`automations.automation`): a thing living in a place with:
  - a trigger: schedule — once, interval, fixed time on chosen weekdays, or 5-field cron in an IANA time zone — or webhook;
  - a prompt and optional description;
  - a target: a new session each run in the place, or an existing session;
  - a tool policy: `read`, `standard` (default for schedules; normal work with destructive actions gated), or `full` (person-only);
  - a guardrail: `ask` (park destructive calls for a person's approval) or `deny`;
  - limits: catch-up hours and webhook runs per hour;
  - a run history (newest 100 retrievable per automation; global log up to 500 rows).
- **Automations app** (`automations.app`): all automations the reader may see, each row's next run and last outcome, an enable switch, New automation, recent runs, the owner's global Pause all switch, a page for each automation (a press on its row, with an arrow back to the list), and a per-place Pause switch for place admins (not at Global, where Pause all covers it). **Back to Coding** above the list goes to the sessions.
- **Left-side rail entry** (`rail.tsx`): the coding rail below **+ New** shows **Automations** (opens the app, where New automation makes one in the current place).
- **Automation view**: status, switch, Run now, Preview, next run times, editor, and for webhooks the URL and one-time secret row.
- **Global pause** (`automations.pause`, seeded in Pi) and per-place pause (`automations.place-switches`, created on demand by a place admin); manual Run now still works while triggers are paused.
- **Agent tools** (`automations.tools`, seeded as **Automation tools**): switches for `list`, `read`, `make`, `change`, `switch`, `run`, `runs`, `times`, plus `config`/`switch-tool` for the tools thing. Agents can make scheduled automations targeting their own session; they cannot create webhook triggers or `full`-access runs.
- **Guardrail**: `standard` runs gate destructive calls — recursive delete, hard reset, force push, remote branch delete, PR merge/close, destructive DB queries, `sudo`, kill, power control, disk format/write, package publish, common deploy commands, and the built-in remove tool. `ask` parks the call for a person's approval via a request; `deny` blocks with a clear message. Read-only runs allow only reading tools.
- **Webhook endpoint**: `POST /x/automations/hook/<automation>` with token, HMAC-SHA256, Standard Webhooks or local-only auth; filters on headers/body/query; dedupe key template; coalescing windows (latest payload wins); 1 MiB body cap and per-automation hourly limit; untrusted payloads fenced in `<untrusted_event>`.
- **Reliability**: agent-made recurring schedules expire after 30 days unless a person edits or enables them; 3 consecutive failures auto-pause; desktop failure notices on macOS/Linux (`AUTOMATIONS_NOTIFY=0` disables); stale running runs reconcile lost worker reports from session answers within ~10 minutes (`AUTOMATIONS_RECONCILE_MS`).
- **Editor**: model picker for optional model override, and a webhook filter editor (equals / one-of on dotted paths). Edits stay in the page until they are saved or discarded, so leaving the automation keeps them (a reload does not). Save keeps what someone else saved meanwhile, except in a field you changed too, and a wrong field says so under it. A session to wake is picked by name, and a setting shows only where it applies.

## Batch 1 status

All previously deferred Batch 1 gaps are implemented: coalescing, per-place pause UI, desktop failure notices and lost-report reconciliation, 30-day expiry of agent-made recurring schedules, model picker, and webhook filter editor. Automated tests cover the backend/agent paths; page tests cover the editor and the pause switches in a real browser. Both Batch 1 surfaces stay free of any Threads dependency.

## Files

| File | Role |
| --- | --- |
| `plugin.json`, `plugin.ts` | Manifest and name maker |
| `contract.ts` | Kinds, schedules, triggers, targets, tools kind, request, entry, remote list |
| `schedule.ts` | Zero-dependency cron/fixed/interval/once evaluation with timezones and DST |
| `prompt.ts` | Prompt/title rendering, untrusted payload fencing |
| `guardrail.ts` | Read-only allowlist and destructive-call classifier |
| `store.ts` | Tables and server store: automations, runs, pending outbox, seen keys, flags, timer claims |
| `automation.ts` | Server implementation of the automation, pause and tools kinds, secret creation |
| `runner.ts` | Polling scheduler, coalescing flush, expiry, delivery and lost-report reconciliation |
| `notify.ts` | Best-effort desktop failure notices (macOS `osascript`, Linux `notify-send`) |
| `hook-route.ts` | Webhook route, auth verification, filters, limits |
| `mine.ts` | Live `MyAutomations` reader list filtered by `Gives` |
| `worker.ts` | Code Mode agent tools, guardrail hook, run report hooks |
| `form.ts` | What the editor works out: remaining edits, what is wrong with a field, date-times |
| `web-plugin.ts` | The maker of the page's names (the unsaved edits' page slot) |
| `web.tsx`, `rail.tsx`, `page.tsx`, `automation-view.tsx`, `automations.module.css` | App, left-rail controls, detail/editor, make form |
| `test/` | Schedule/DST, prompt/guardrail, server kind, worker tool, webhook route/coalesce/expiry/reconcile, form and page tests |

## Develop

```sh
npm run format
npm run check
npm test
```
