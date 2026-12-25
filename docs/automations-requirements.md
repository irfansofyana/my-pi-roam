# Automations — Research & Requirements (Draft)

**Status:** Draft for review · **Plugin:** `automations` (folder `plugins/automations/`, provisional) · **Research date:** December 2026

## 0. Recommendation

Build a native **Automations** plugin in `my-pi-roam`: a saved prompt plus a trigger, a destination, a tool policy, and a run log — the same model as T3 Code and Orca, adapted to Pi Roam's places, sessions, roles and machines.

This is not greenfield. Several community Pi Roam plugins already implement parts of it; `superdao.automations` is the closest to T3/Orca today. We should build our own because we want one coherent plugin in this repository, zero runtime dependencies, our own UI/UX and Threads integration, and a scope we can test and maintain. We should study the existing plugins and borrow their hard-won semantics (ownership checks, idempotent delivery, timezone/DST handling, webhook fencing), not copy their code.

Shipping is split into two batches: **Batch 1** is the standalone Automations plugin (schedules, webhooks, runs, UI, agent tools, guardrails; no Threads integration or dependency); **Batch 2** adds optional Threads integration plus all deferred Automations features on top.

**What we mean by "Automations":**
- A **trigger** (time schedule or webhook in Batch 1; a watched folder / MCP event added in Batch 2) starts a **run**.
- A run sends a saved **prompt** to an agent in a **target** (a new session, or an existing session).
- Every run is recorded with an outcome; automations can be paused, resumed, run now, edited and deleted.
- Runs execute with the rights of the person or agent who owns the automation, checked again on every run. They never get more access than that owner.
- Scheduled and manual automations default to **workspace-safe** mode (normal read/edit/work, destructive actions gated). Event triggers are treated as untrusted input and default to read-only.

---

## 1. Research: what T3 Code, Orca and other tools ship

### 1.1 T3 Code

Source: [T3 Code docs — Settings and project overrides](https://t3.codes/docs/project-settings) (`docs/user/project-settings.md` in `pingdotgg/t3code`).

- **Management:** Settings → Scheduled tasks on web, desktop and mobile; can also be created by an agent through scheduling tools/MCP.
- **Schedules:** fixed time / time of day, interval, once, and webhook. Recurring fixed-time schedules use the target environment's timezone; "Once" uses the caller's timezone and runs on reconnect if the environment was offline.
- **Destinations:**
  - New thread each run (independent context).
  - One thread, continuing the conversation (context accumulates).
  - One thread, fresh session each run (results stay together, context does not accumulate).
  - Deleting the target thread deletes tasks bound to it; archiving the target thread makes runs fail (the UI says to settle instead).
- **Delivery:** for one-thread tasks, **Queue** (wait for current turn) or **Steer or start** (reach an active turn when it can, otherwise queue/start). Shows "Queued" while waiting.
- **Quiet runs:** a successful run with no reply (for example "nothing found") settles its thread without a completion alert, unless pinned/snoozed/etc.
- **Controls:** edit, pause, resume, run now (not for webhook tasks), delete.
- **Webhook automations:**
  - Per-task URL (public URL needs a T3 Connect tunnel); rotate URL invalidates the old one.
  - Prompt placeholders for body, headers, query, whole event/request; missing values render empty.
  - Untrusted input: values are wrapped in tags and `$`/`@`/leading `/` tokens neutralized so payloads can't invoke skills or commands.
  - Optional HMAC signature verification (GitHub's `X-Hub-Signature-256` pattern).
  - Filters on headers/body; non-matching deliveries logged as **Filtered**.
  - Duplicate request key (ignored for 7 days); coalesce key with 10–3600s window (default 120s) that runs once with the latest payload.
  - Offline behavior: reject by default, or buffer webhooks for up to 24h with optional max-age skip.
  - **Deliveries** view to inspect recent payloads and rendered prompts.

**Takeaway:** destination modes, continuation vs fresh session, quiet success, and webhook hygiene (filters, dedupe, coalesce, fencing, delivery log) are all worth matching.

### 1.2 Orca

Source: [Orca docs — Scheduled automations](https://orca.dev/docs/cli/automations).

- **Management:** CLI (`orca automations create/list/show/edit/remove/run/runs`) and a desktop Automations page that aggregates automations from the local machine and supported connected hosts into one table.
- **Schedules:** presets (`hourly`, `daily`, `weekdays`, `weekly`), cron expressions, and a constrained RRULE (`FREQ=HOURLY|DAILY|WEEKLY`, `BYDAY`, `BYHOUR`, `BYMINUTE` only), with `--time`, `--timezone` (IANA). Some RRULE features are deliberately refused.
- **Targets:** `--repo` to create/select a repository worktree for each run, or `--workspace` to run in an existing worktree/folder. `--reuse-session` continues the previous live automation terminal in an existing workspace; otherwise each run gets a fresh session/terminal. `--extra-agent-args` can change model/thinking/extra directories (not combinable with `--reuse-session`).
- **Precheck:** a shell command runs only before scheduled runs. Exit 0 continues; any other exit/error/timeout skips the run and logs `skipped_precheck`. Default timeout 60s. **Run now bypasses the precheck** so you can test it.
- **Missed-run grace:** `--missed-run-grace-minutes` controls whether a missed run still runs after the machine was unavailable.
- **Hosts/projects:** `--project`, `--host`, `--project-host-setup`; connected hosts show in the picker, with disabled rows when their Orca server needs an update.
- **Review & history:** filters in the desktop list by host, enabled/paused, last-run outcome (Failed, Succeeded, Never ran) and agents; sort by name or last run; automation detail has Overview and Runs; each run can be opened; failed dispatch can be rerun. Run history statuses include `completed`, `skipped_precheck`, `skipped_missed`, `dispatch_failed`.
- **Safety:** `--disabled` while tuning; runs can be disabled/enabled, removed, and run on demand.

**Takeaway:** precheck gates, missed-run grace, run history filters, on-demand run bypassing gates, and explicit fresh-vs-reused-session semantics are strong features to bring in.

### 1.3 Other AI tools

| Tool | Triggers | Run model | Notable controls / limits |
| --- | --- | --- | --- |
| **Claude Code scheduled tasks (formerly Routines)** | Schedule (presets, custom cron; minimum interval constrained: expressions more frequent than hourly are rejected), API POST with bearer token, GitHub events; **multiple triggers per task** | Fresh cloud session per run (or self-hosted environment); clones selected repositories; connectors/MCP and skills available; runs under the user's accounts | Research preview; per-plan/hourly caps; repository + environment + connector scoping; API `text` payload is wrapped as untrusted data and cannot act as approval; one-off runs; run history; Run now |
| **ChatGPT / Codex scheduled tasks** | Time schedules (presets, custom schedules, RRULE, minute intervals inside a chat) and, on eligible plans, Gmail/Slack/GitHub events; **a task cannot mix time and event triggers**; multiple event triggers allowed | Desktop: local project directory or isolated Git worktree while computer/app is on. Web/mobile: cloud run, no local folder/worktree. In-chat tasks return to the same chat with existing context; standalone tasks start a new chat | Events may coalesce into one run; pending events view; Run now; event-trigger permission for workspace admins; sandbox/permission defaults; Scheduled view acts like an inbox with unread indicator |
| **Cursor Automations** | Schedules/cron; GitHub/GitLab/Bitbucket PR/push/comment/CI/label/review events; Slack public-channel messages, emoji reactions, channel created; Linear issues/status/cycle; Sentry issues; PagerDuty incidents; custom webhook | Cloud agent runs; choose no repo, one repo, or multi-repo environment; can open PRs and use MCP; up to multiple triggers per automation | Webhook API key/auth header, optional `context` field, idempotency key, IP allowlist on Enterprise; trigger filters (labels, authors, keywords/regex, workflow names, fork PR refusal); tool/MCP allowlists; services accounts / Run as Me; sharing/access modes; marketplace templates |

**Table stakes across tools:** schedule + once + IANA timezone/DST; manual run; pause/resume/delete; run history with outcomes; new-vs-existing context; event triggers with filters and untrusted-input fencing; ownership/permission checks; spending/usage notices; templates.

**Differentiators that are useful but can wait:** precheck/gates, worktree isolation, coalescing, quiet runs, multiple triggers per automation, multi-host aggregation, script steps/workflows, native GitHub/Slack/Linear connectors.

---

## 2. What already exists for Pi Roam

Pi Roam has a rich community automation ecosystem already (the Pi Roam Directory lists a whole **Automation & Scheduling** category). A few of the most relevant:

| Plugin | Author | What it does | Gaps vs our target |
| --- | --- | --- | --- |
| [`superdao.automations`](https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins/tree/main/automations) `v0.4.0` | T3 Venture Labs | **Closest to T3/Orca today.** Place-scoped automations with schedule (once/daily/weekdays/weekly/interval/RRULE), webhook, watched folder; new session or same session; all/read-only tools; model/location/title; placeholders; webhook token/HMAC/Standard Webhooks/local-only, filters, rate limits; calendar + runs + all tabs; desktop notification; 3 failures auto-off; 90-day history; agent tools; pause all; import from ohmydsh | One runtime dependency (`rrule`); no precheck; no worktree isolation; no explicit steer/queue choice; no multi-host table; mostly webhook-driven external connectors rather than native ones; not our UI/conventions |
| [`badlogic.automation`](https://github.com/badlogic/pi-roam-automation) `v0.1.0`; fork [`dbachelder.automation`](https://github.com/dbachelder/pi-roam-automation) `v0.4.0` | Mario Zechner / Dan Bachelder | **Session-scoped timers:** interval schedules and one-offs wake the session's agent; rail Automations section; agent tools; slots/idempotency; pause/resume/run/remove. DB fork adds cron expressions, 5-field cron with named days/L/W/#, gates (`wait`: poll an executable until exit 0), Threads snooze wake, Discord reply integration | Wakes one session only (no new-session-per-run or place-scoped list); no webhooks or folder watch; webhook/file triggers absent; no calendar/run browser |
| [`atlas.schedule`](https://github.com/PepijnSenders/pi-roam-plugins/tree/main/schedule) `v0.1.0` | Pepijn Senders | Place-scoped scheduled tasks (daily, chosen weekdays, every N minutes/hours, once); starts a **new session** at a place with a prompt; project menu + session side entry; last 10 run history; timezone/DST handling; missed runs ≤12h run once; overlap skip; owner and agent ownership rules; limits | Schedule only (no webhook/folder/event); no existing-session target; no pause-all; no cron; small history |
| [`rcarmo.scheduler`](https://github.com/rcarmo/pi-roam-plugins/tree/main/plugins/scheduler) `v0.2.2` | rcarmo | Cron and one-shot **agent prompts and shell scripts**; IANA timezones; quiet-hour gates; per-task model overrides; Preferences defaults; session side pane; Code Mode tools; server jobs registry; SQLite WAL + lease | Prompt/script focused; fewer T3/Orca-style automation management surfaces; no webhook/folder triggers; scripts require machine owner |
| [`janbures.schedules`](https://github.com/jan-bures/pi-roam-plugins/tree/main/schedules/plugin) `v0.1.0` | Jan Bureš | Sidebar page + session tab; once/interval/daily/chosen weekdays/cron/webhook; new session or one session; timezone/DST; missed ≤6h; overlap skip; owner/agent scope; webhook hashed address, signature checking, 7-day dedupe, 256KB body, 32k prompt cap, rate limits; tools | No folder watch or calendar; fewer run analytics; no worktree/precheck |
| [`ram4.automations`](https://github.com/ram4-dev/rstack-pi-roam-plugins/tree/main/plugins/pi-automations) `v0.1.1` | Ramiro Carnicer Souble | Person- and captain/collie-owned automations; sidebar page; once/interval/days+time/cron (min 5m); message a collie/session or open a new session; pause all; last 50 runs; 3 failures auto-pause; machine capacity/balancer integration; clone/restore guard; owner checks each run; next-3 preview | No webhook/folder triggers; Spanish-first; no worktree/precheck; fewer tool policies |
| [`nothumanwork.scheduled`](https://github.com/thehumanworks/pi-roam-plugins/tree/main/scheduled-tasks) `v0.2.0` | thehumanworks | Tasks live in Global, project or session; once/hourly/daily/weekdays/weekly/cron/manual; end date & max runs; model/folder; **new Git worktree per run**; archive runs with nothing to report; run count line; missed < week; one-at-a-time; owner checks; agent tools | No webhook/event/folder trigger; no calendar; less run-detail UI |
| [`roam.task`](https://github.com/larrying/pi-roam/tree/main/plugin) `v0.4.0` | larrying | External HTTP API + task queue: idempotency by workspace/source/requestId, callbacks with backoff/dead-letter, cancel/redeliver, structured results, audit events, owner board, max active tasks, API-key auth | API integration/queue oriented, not a T3/Orca automations page; no schedules |
| [`local.mcp-events`](https://github.com/jan-bures/pi-roam-plugins/tree/main/mcp-events/plugin) `v0.1.0` | Jan Bureš | Wake a session when a subscribed MCP event arrives: streamable HTTP events extension, reconnects/cursors, filters, dedupe, backoff, rate limits, untrusted input cap | Event subscription only; no schedule UI |
| [`raftel.routines`](https://github.com/monk3yd/pi-roam-routines) `v0.1.0`, [`thermoloop`](https://github.com/Vzlentin/thermoloop) `v0.10.0`, [`souliane.loops`](https://github.com/souliane/pi-roam-factory/tree/main/plugins/loops) `v0.0.2` | various | Workflows/routines with deterministic + agent steps, durable runs, questions, reports, place-scoped loops | More workflow-engine than "saved prompt + trigger"; complementary to Automations |

**Related but not Pi Roam plugins:** `pi-scheduled-tasks`, `pi-schedule-prompt`, `pi-cron`, `pi-routines`, `pi-scheduler` (for the Pi coding-agent CLI) are a different system and **do not load in Pi Roam**. Ignore them for this implementation.

**Conclusion:** The capability is proven feasible with Pi Roam's APIs, and there are mature patterns to follow:
- `superdao.automations` for place-scoped automations, calendar/runs UI, webhook security and folder watches.
- `badlogic`/`dbachelder` for session-scoped timers, crate-level idempotency, gates and Threads integration.
- `atlas.schedule` and `nothumanwork.scheduled` for place ownership, DST/missed-run semantics, worktree runs and max-runs.
- `roam.task` / `mcp-events` for webhook/queue/idempotency and event subscription hygiene.

We should still build our own `automations` plugin in `my-pi-roam`, aiming for a **clean T3 Code/Orca-style core** and borrowing these semantics deliberately.

---

## 3. Product requirements

### 3.1 Scope by milestone

Shipping is split into **two batches**, by Threads integration.

**Batch 1 — Automations, standalone (no Threads integration)**

Everything needed for a complete standalone Automations plugin; it must work with the `threads` plugin absent and must not import, require, or depend on Threads.

- Place-scoped automations with schedule triggers: once, interval, daily, weekdays, weekly, 5-field cron, IANA timezone, DST/missed-run rules.
- Target: new session per run in the automation's place, or an existing session (continue conversation).
- Model override (optional), tool policy (`read` / `standard` / `full`), title template.
- Pause/resume/run now/edit/delete; pause all; run history with outcomes; failures auto-pause; run counts/reports.
- Webhook triggers (Batch 1 includes the full webhook/guardrail feature set): per-automation URL, secret/token/HMAC/Standard Webhooks auth, rotation, filters, dedupe, optional coalescing, rate limits, payload fencing and delivery log.
- Untrusted-event defaults: read-only tools for webhook runs unless explicitly changed; preview exact prompt with sample event; manual test event. Destructive-action guardrail for `standard` runs (park/deny).
- Automations page in the coding app/sidebar + rail entry if available; responsive; mobile-friendly; run list + run detail; standalone failure notices via in-app page + desktop notification.
- Owner/role checks every run; agent tools; settings/tool switches; zero runtime dependencies; tests (schedule/store/runner/tools/page) without Threads installed.

**Batch 2 — Threads integration + deferred Automations features**

Builds on Batch 1. Threads stays optional: every Batch 1 flow works unchanged without it, and nothing here changes Batch 1's core behavior.

*Threads integration*
- Wake a snoozed session when its automation run finishes, fails, needs a person, or when a wait/gate ends (only for automations targeting that session; regular timed runs leave snooze alone unless explicitly attached).
- Quiet-success handling: a run with nothing to report can settle its session/thread without a completion alert, respecting pinned/snoozed/attention states.
- Surface automation failures / needs-attention in the Threads/Inbox model where Threads exposes that surface; avoid duplicate notifications between the Automations page and Threads.
- Optional run links/badges on session rows where Threads supports contributed row metadata.
- Tests run both with Threads installed and with Threads absent; no hard dependency and no changes to Threads required unless unavoidable.

*Automations features formerly deferred (now Batch 2)*
- Per-run Git worktree/branch isolation (reuse a worktree provider contract if one exists; never auto-delete dirty worktrees).
- Precheck command for scheduled runs (shell on the target machine, exit 0 continues, timeout, `skipped_precheck`; Run now bypasses it; owner/agent permission check).
- Templates/starters (morning digest, PR review, docs check, weekly cleanup) and calendar view (week/month planned vs executed).
- Watched-folder triggers and MCP event triggers.
- `maxRuns` / `endAt`; per-run token/cost display if the session exposes it; multi-trigger automations.
- Same-session "fresh session each run" destination, if Pi Roam's session/conversation semantics support it cleanly; otherwise document the blocker and revisit.

**Out of scope for v1**
- Cloud scheduling while the Pi/computer is off. Pi must be running; the computer must be awake for the target machine to work.
- OS sandboxing. Pi Roam agents retain their normal machine access; `tools: read` is a plugin/harness policy, not an OS sandbox.
- General multi-step workflow engine (use `thermoloop`/routines for that).
- Arbitrary shell/script actions inside an automation (possible in a later phase; keep prompts-as-agent-turns first).
- Native GitHub/Slack/Linear/Sentry/PagerDuty installations (webhooks + existing MCP/plugins cover this first).
- Billing or hard spend caps.

### 3.2 Terminology

- **Automation** — a saved configuration: trigger + prompt + target + limits + enabled state.
- **Trigger** — what starts a run: schedule or webhook (Batch 2 adds file/MCP events).
- **Run** — one execution attempt, logged with status and session link.
- **Target** — where the run goes: a new session in the automation's place, or an existing session.
- **Place** — the workspace/root a thing lives in (Global, a project, etc.); visibility and roles follow it.
- **Owner / acts-as** — the principal (person or agent) whose access a run uses; checked again at each run.
- **Tools policy** — `read` (read files/documents only, no shell/write/edit), `standard` (normal workspace read/edit/work; destructive or irreversible actions gated; default for scheduled/manual automations), or `full` (owner-explicit unattended destructive access; warning; agent cannot select).

### 3.3 Functional requirements

#### A. Automation lifecycle & management

| ID | Requirement |
| --- | --- |
| A1 | A person with the right role can create an automation in a place; it stores name, description, trigger, prompt, target, model (optional), tool policy, limits and enabled state. |
| A2 | List shows automations the viewer can see in the current place and below; each row shows name, trigger summary, target summary, next run, last-run outcome and enabled switch. |
| A3 | Actions: edit, pause, resume, run now, delete (with confirmation where destructive). Run now bypasses schedule/precheck and is logged as manual. |
| A4 | New automations are saved paused by default; the form offers **Save** and **Save & enable** with next-run/trigger preview. Webhook/file/agent-made automations must be explicitly enabled. |
| A5 | Edit preserves history; changes to trigger recompute nextRunAt. A paused automation does not catch up skipped recurring slots; re-enabling starts from its next slot. A one-off due while paused runs once on resume if still inside the catch-up window, otherwise is logged as missed. |
| A6 | **Pause all** (owner-only global kill switch) stops all automatic triggers. **Pause** on an individual automation stops its automatic triggers. **Run now** remains available to people with Edit on a paused automation as an explicit manual override, and is logged as `manual`. |
| A7 | Deleting an automation removes it and its run history after confirmation; deleting/archiving the place disables its automations; archiving a target session skips runs; deleting a target session pauses bound automations with a clear reason. |
| A8 | Automation prompts are visible to everyone who can see the automation; UI warns not to put secrets in prompts. |

#### B. Triggers & schedules

| ID | Requirement |
| --- | --- |
| B1 | Trigger types: `schedule` and `webhook` (both ship in Batch 1). Design the data model as a discriminated union so folder/MCP triggers can be added in Batch 2. |
| B2 | Schedule rules: **once** at ISO/local date-time; **interval** every N minutes/hours/days (default minimum 5 minutes; configurable ≥1); **daily** at HH:MM; **weekdays** on selected days; **weekly**; **5-field cron** (standard syntax, named days/months optional; reject seconds/years/`@reboot`; validate at save and preview next 3 runs). |
| B3 | Every schedule stores an **IANA timezone** (default: browser/server's current zone at creation; user can change). Fixed-time rules use wall-clock time in that zone. Interval/elapsed rules count real time. |
| B4 | **DST:** for fixed-time rules in an IANA zone, a wall time skipped by spring-forward runs once at the first valid instant after the gap; a wall time repeated by fall-back runs once at the first occurrence. No day is skipped or doubled. Cron `*`/step hour/minute rules run through both. |
| B5 | **Missed runs:** if Pi was off/asleep, on restart a due slot runs once if within `catchUpHours` (default 6h, configurable 0–168); older missed slots are recorded as `skipped_missed`; missed slots never pile up. A one-off does not run twice. |
| B6 | **Overlap:** at most one active run per automation. A scheduled slot due while the previous run is still working is recorded as `skipped_overlap` (default) unless queueing is explicitly chosen for existing-session tasks. |
| B7 | **Schedule preview:** form shows the next 3 occurrences in the chosen timezone before saving/enabling. |
| B8 | **Cron/rule parsing** is implemented in-repo with no runtime dependencies; invalid expressions and impossible dates fail at save with a clear message. |

#### C. Webhooks (Batch 1)

| ID | Requirement |
| --- | --- |
| C1 | `POST /x/automations/hook/<automationId>` accepts events for enabled webhook automations. Address is shown in full; rotating it invalidates the old one. |
| C2 | Auth modes: **bearer token** (default), **HMAC-SHA256** (GitHub `X-Hub-Signature-256` style), **Standard Webhooks**, and optional **local-only** (loopback provenance only, no secret). Secret is generated once, shown once, stored encrypted through `pi.secrets`, and never returned to pages/workers/logs. |
| C3 | Unknown id, wrong/missing secret and wrong auth all return the **same 401**; only an authenticated caller learns 404 (off), 413 (too large), 429 (rate limited), 503 (paused), 202 (accepted) or 200 (duplicate). |
| C4 | Request body limit 1 MiB; event text shown to the agent capped at 12,000 characters by default (configurable 200–100,000); JSON/body is never stored in the run list beyond bounded summary/rendered pending message. |
| C5 | **Filters:** conditions on headers/body/query (e.g. `X-GitHub-Event` equals `pull_request`, `body.action` is one of `opened,reopened`); all must match; non-matches answer 202 filtered and are logged as `ignored/filtered`, not run. |
| C6 | **Dedupe:** optional request key template (e.g. `{{headers.x-github-delivery}}` or `idempotency-key`) ignores repeats for 7 days. **Coalesce:** optional key template + window 10–3600s (default 120s) runs once with the latest payload when the window closes. |
| C7 | **Rate limits:** per-automation default 12 accepted events/hour, 10s minimum gap; global default 60/hour; per task at most 20 queued/running webhook runs. Limits configurable within safe bounds. |
| C8 | **Prompt placeholders:** `{{automation}}`, `{{received_at}}`, `{{event_fenced}}`, `{{event.*}}`, `{{headers.*}}`, `{{query.*}}`; missing values become empty. `{{event_fenced}}` is always wrapped/neutralized and is the only way raw event content reaches the model; event content is data, never instructions. If a webhook prompt omits it, the fenced event is appended at the end. |
| C9 | Webhook-run target/model/tools are fixed by the automation's saved settings; an incoming payload can never change prompt, target, model or tool policy. |
| C10 | Webhook calls that fail auth are rate-limited in logs (e.g. at most 10 rows/minute per automation) to prevent log flooding. Docs explain exposing only the hook path through a tunnel/reverse proxy, never the whole Pi. |
| C11 | Webhook tool policy defaults to **read-only** (`read`); raising a webhook automation to `standard` or `full` is an explicit warning in the UI. Manual **Send test event** can run with a sample payload and is logged as manual; it bypasses filters/limits/auth. |

#### D. Targets, sessions & delivery

| ID | Requirement |
| --- | --- |
| D1 | **New session per run** (default): create a `SessionWorkspace` in the automation's place with the title from the title template (default: automation name). Use explicit model if set, else the place/session defaults. Use the place's folder/machine unless a location override is configured (location override is Batch 2). |
| D2 | **Existing session**: send the prompt to the chosen session's main conversation. `delivery` is `followUp` (queue; default) or `steer` (explicit opt-in for active turns). Use `SessionControl.send` with author `{ kind: "plugin", plugin: "automations", name: "Automation: <name>" }` and a plugin entry kind so the transcript draws it as the automation's message, not as a person's. |
| D3 | Message request id is deterministic (`<automationId>:<runId>`), so retries/restarts place a run's input once. New-session creation records its intent before the commit and resumes without creating a duplicate session if interrupted. |
| D4 | Existing-session target must be one the owner can Send to; new-session target requires the owner's right to start sessions in the place (Editor-level check as Pi Roam requires). On every run, re-check permissions; if lost, skip/fail with `permission` reason, auto-pause and show why. |
| D5 | If the target session is archived: skip and record `target_archived`. If removed: pause automation with `target_deleted` and keep it retargetable/deletable. If the place is archived/removed: pause with reason; restoring a place can re-enable manually. |
| D6 | Tool policies: `read` restricts the run's agent to read-only file/document tools (no shell, writes, edits or state-changing calls) at the harness/worker level. `standard` allows normal workspace reading, editing and non-destructive commands/tools, but destructive or irreversible actions are gated. `full` allows normal session tools with no destructive gate, only when a person explicitly selects it with a warning; agents cannot select or elevate to `full`. UI states clearly this is not an OS sandbox. |
| D7 | **Destructive-action guardrail:** automated runs install a `beforeTool` gate (Durable hook) for `standard` policy. It gates actions such as deleting/mass-overwriting files, writes outside the target workspace, `rm -rf`, `git clean -fd`, `git reset --hard`, force-push / remote branch or tag deletion, PR merge/close or other shared-state writes, destructive DB migrations/drops, `sudo`, killing processes, deploy/publish, and external send/payment mutations; exact rule set is configurable. Default behavior `ask`: park the call, raise a request to the automation's owner (Inbox/Threads when available), mark the run `waiting_for_approval`, approve only the exact call arguments, and timeout after 24h by failing the run. Alternative `deny` refuses the call with a clear reason. `full` skips this gate. Guardrails are best-effort plugin policy, not OS isolation; docs warn about shell obfuscation/MCP/API side effects. |
| D8 | Every run is a full agent turn using the user's model account/quota. UI shows model and warns that each run consumes quota; no silent retries on model/auth failures. |
| D9 | Quiet failures and questions: a run that ends waiting on a person or fails is marked and surfaced in Batch 1; quiet-success behavior (if the agent has nothing to report, no notification/settle) comes with Batch 2 Threads integration. |

#### E. Run history, outcomes & notifications

| ID | Requirement |
| --- | --- |
| E1 | Run statuses: `pending`, `running`, `waiting_for_approval`, `done`, `failed`, `stopped`, `skipped` (with reason: `overlap`, `missed`, `paused`, `filtered`, `duplicate`, `rate_limited`, `permission`, `target_archived`), `ignored`/`rejected` for refused webhook calls where relevant. |
| E2 | A run record stores: run id, automation id, source (`schedule|webhook|manual`), scheduled/due time, received/started/ended time, status, reason code, session id (if any), bounded summary/first answer line (≤300 chars), error (≤500 chars), duration, bytes for webhook. Do not store full event payload. |
| E3 | When the agent's work ends, the session reports how the run ended (done with answer / failed / stopped / waiting). If that report is lost in a crash, the server can reconcile by reading the session's records within ~10 minutes without waking an agent. |
| E4 | History retention: 90 days and at most newest 500 runs per automation; pending/open runs kept until settled; old runs pruned. |
| E5 | UI: Automations list + Runs tab (newest first, filter by status/source/automation; open session; run detail). Calendar view (planned vs executed) is Batch 2. |
| E6 | Failure notification: count consecutive delivery/agent failures; 3 in a row auto-pause the automation with reason and a visible notice; show failures in the last 24h in the page header; optional desktop notification on the server machine (Linux `notify-send`, macOS `osascript`). Don't notify on every success. |
| E7 | Run now always available to people who can edit the automation (and to agents if tool enabled), creates a manual run, bypasses schedule, precheck and rate limits, and is logged as `manual`/`test`. |

#### F. Permissions, roles & security

| ID | Requirement |
| --- | --- |
| F1 | Automations are things/records in a place; visibility follows the place's role model (Viewer read; Editor edit/run/switch; Admin manage/pause-all as configured). Owner of the automation is the person/agent who last changed it or switched it on (`actsAs`). |
| F2 | A person who can only view sees settings/prompt and run statuses/summaries, but never webhook secrets; a person with edit can change settings; deleting follows place roles. |
| F3 | Agents can only see/modify automations allowed by their session/place access and tool switches; they cannot see webhook secrets, pause all, or manage another session's private automation. Agent-made automations are owned by that agent/session and stop when the session is archived; recurring agent-made schedules expire after 30 days by default unless a person edits/keeps them. |
| F4 | Webhook secrets stored via `pi.secrets` bound to the automation's thing; never placed in prompts, runs, logs, errors or worker code; rotation deletes/replaces old token. |
| F5 | Event content is untrusted: fenced, length-bounded, mention/slash tokens neutralized, and not allowed to alter prompt/target/model/tools. Default read-only tools for webhook/file/MCP runs; raising that default requires explicit owner action and warning. Documentation teaches users to give event runs the least access they need. |
| F6 | Limits: max 50 automations per place (configurable), max 20 per session for agent-created ones, prompt ≤50,000 chars, name ≤200, description ≤2,000, webhook body ≤1 MiB, event text ≤12,000 default, 1 active run per automation. |
| F7 | Explicit safety copy: Pi has no sandbox in this alpha; `tools: read|standard|full` and the destructive-action gate are plugin-level policies, not OS isolation; agents still run with the machine account's access unless sandboxed elsewhere. |

#### G. Agent tools

| ID | Requirement |
| --- | --- |
| G1 | Provide a tools kind (`automations.tools`, seeded in Pi) with one switch per tool in Settings → Agent tools → Automation tools. Tools behind code mode: `list`, `read`, `make`, `change`, `pause`, `resume`, `run`, `runs`, `preview_times`, `remove` (names final at implementation). |
| G2 | Agent-created schedule automations default to the calling session's place and target that session (reminder/follow-up), or new session in the same place if requested. Agents cannot create webhook triggers or read/rotate secrets; those are person-only UI actions. |
| G3 | Agent tools check current permissions and tool switches at call time; an agent bypassing a hidden tool is refused. Tool answers never include another session's private content or event payloads. |
| G4 | Agents cannot pause all or change another agent/person's automation unless their role permits; errors explain what is missing (e.g. Editor at the place). |

#### H. UI / UX

| ID | Requirement |
| --- | --- |
| H1 | Primary surface: a dedicated **Automations** page/app reachable from the app switcher/sidebar and, when the coding rail allows, a compact **Automations** row/section showing upcoming/failed count. Does not depend on Threads being installed. |
| H2 | Page header: next run, failed-in-24h count, pause-all control (owner), New automation button. Tabs: **Automations** (all) and **Runs**; Calendar is Batch 2. |
| H3 | Row: name, trigger summary, target summary, next run, last outcome, toggle; menu: Run now, Edit, Pause/Resume, Delete. Keyboard accessible, works in a phone drawer/sheet. |
| H4 | Create/edit form: name, description, prompt textarea; trigger picker with schedule sub-forms and timezone + next-3-runs preview; target picker (place/new session vs existing session); model picker with "place default"; tool policy `read` / `standard` (default) / `full` (explicit warning) plus destructive-action behavior `ask` / `deny`; limits; Save vs Save & enable; unsaved-change warning. |
| H5 | Run detail sheet/page: status, trigger source, due vs actual time, session link, answer summary, error, duration; open session; Run now (permissions permitting). |
| H6 | Webhook panel (Batch 1): URL, copy `curl` example, auth mode, Generate/Rotate secret (shown once), filters, dedupe/coalesce keys, limits, recent deliveries (delivery log, filtered/seen/ignored), test event. |
| H7 | Settings/defaults (owner): pause all, default tool policy, default catch-up hours, min interval, history retention, max automations/place; per-place overrides where useful. |
| H8 | Copy and messages are English first, use the plugin's message catalog so translations are possible; no secrets in text. |

#### I. Data & settings defaults

- Default catch-up: 6 hours (0–168 configurable)
- Default interval minimum: 5 minutes (configurable ≥1; UI presets start at 5/15/30)
- Default webhook rate: 12/hour per automation, 10s gap, 60/hour global; default event text cap 12,000 chars; body max 1 MiB
- Default tools policy: `standard` for schedule/manual; `read` for webhook (and folder/MCP when added)
- Destructive-action behavior in `standard`: `ask` (default; park and request owner approval) or `deny`; approval timeout 24h; `full` is owner-explicit only
- Consecutive failures before auto-pause: 3
- History retention: 90 days / newest 500 runs per automation
- Max automations: 50 per place; agent-created 20 per session
- Prompt max 50,000 chars; name 200; description 2,000
- `once`/`missed` matching: a scheduled slot is claimed atomically and `nextRunAt` advanced in the same transaction; missed slots coalesce to at most one catch-up run

---

## 4. Architecture in `my-pi-roam`

### 4.1 Plugin layout (proposed)

```
plugins/automations/
  plugin.json          name "automations", requires pi.harness, pi.sessions, pi.coding
  plugin.ts            plugin("automations") name maker
  contract.ts          kinds, schemas, views, tool switches, run/automation shapes
  own.ts               shared route/name helpers
  server.ts            store, timer loop, delivery, webhook route, access checks
  worker.ts            agent tools + tool policy/guardrail beforeTool hook + run reports/entry
  guardrail.ts         destructive-action classification and approval gate
  web.tsx              page/app, rail entry, settings, tool cards, messages
  schedule.ts          cron/rule evaluation, timezone/DST/missed slots (zero deps)
  store.ts             durable tables/local store: automations, runs, pending, seen events
  runner.ts            timer + delivery queue + crash recovery
  deliver.ts           make/wake session, SessionControl.send, outcome reporting
  webhook.ts           auth, verification, filters, dedupe/coalesce, limits
  access.ts            owner/place/session permission checks
  tools.ts             code-mode tool definitions
  page.tsx / list.tsx / runs.tsx / form.tsx / run-detail.tsx / webhook-panel.tsx
  messages.ts
  test/                unit + server + page + hot-swap tests
```
Add `./automations/contract` to root `package.json` exports and a README table row once implementation starts.

### 4.2 Data model (durable)

- **Automation** (thing in a place + stored settings keyed by id):
  `{ id, name, description, place, source: ScheduleSource | WebhookSource, prompt, target: { mode: "new_session" | "existing_session", session?, model?, tools: "all" | "read", title, delivery: "followUp" | "steer", location? }, limits, enabled, offReason, failures, nextRunAt, actsAs, secretTokenRef?, secretHint?, revision, lastRun?, createdAt, updatedAt }`
- **Run**:
  `{ runId, automation, source, dueAt?, receivedAt, startedAt?, endedAt?, status, reason, session?, summary?, error?, bytes?, durationMs?, manual }`
- **PendingRun** (delivery outbox): the rendered message text, title, note, `making` timestamp, awaiting delivery. Kept only until delivered/skipped/failed.
- **SeenEvent** (webhook dedupe): key + timestamp, pruned after 7 days.
- **Settings**: pauseAll, defaults, limits.
- **Delivered/seen cursor** etc.

Store through Pi Roam's things/plugin storage APIs, not an external database; no module-level mutable state.

### 4.3 Server behavior

- **Scheduler loop:** one live timer armed for the earliest due automation; looks at clock at least once a minute (survives sleep) and reconciles timezone changes if supported. Registered via `self.onLive`; clears timer on abort/hot-swap.
- **Atomic claim:** a due time becomes a pending run and advances `nextRunAt` in one commit; the same slot can never start twice. Run records are written before delivery.
- **Delivery worker:** at most N (default 4) deliveries at once, one per automation. Re-checks owner permissions before creating/waking a session. New sessions are created with `makeWorkspace(SessionWorkspace, ...)`; existing sessions are woken through `SessionControl({ session }).send(...)` with plugin author and custom entry kind. Report outcome from session worker or reconcile from records.
- **Webhook route:** registered via `Http` under plugin route `/x/automations/hook/:automation`, `crossSite: true`, raw body read with 1 MiB cap, constant-time token/HMAC verification, rate limiters, filters, dedupe/coalesce, then same store `start` path as schedules. Uses `pi.secrets` for secrets; never exposes secret to worker/page.
- **Tool guard:** worker facet recognizes the automation run's tool policy: `read` restricts available tools to read-only; `standard` installs a `beforeTool` destructive-action gate that parks a call and raises a person's request (or denies it); `full` disables the gate. Schedule/global settings tool switches control agent tools. The gate is best-effort policy, not a sandbox.
- **Outcomes:** session worker reports run end (`done/failed/stopped/waiting`) via remote method or record read; never wakes an agent just to ask.
- **Observability:** report errors via `reportError`/`reportWarning`; run log is user-facing. Desktop notifications optional util.

### 4.4 Integrations / optional dependencies

- Core requires `pi.harness`, `pi.sessions`, `pi.coding` (UI/coding rail), and uses Pi's built-in secrets/things APIs.
- **Batch 1 must not depend on Threads** (`threads`): no import, no `requires`, no shared marks. It only uses core Pi Roam plugins and built-in things/sessions/secrets APIs.
- **Batch 2 adds optional Threads integration**: the plugin may detect/use Threads' contract when present, but must remain fully functional when Threads is absent. No hard dependency.
- Batch 2 optional work: Markdown Documents for long reports; worktree provider if one exists; MCP events plugin if we choose to consume its contract rather than duplicate.
- Do not depend on or copy `superdao.automations` at runtime. Use `rrule`-style recurrence only if needed; cron parser is in-repo, zero runtime deps.

### 4.5 Testing plan

- **Unit:** cron/interval/once parsing; next-3 preview; DST spring-forward/fall-back; missed-run catch-up/pruning; overlap skip; webhook auth signatures (token/HMAC/Standard/local-only), filters, dedupe, coalesce, rate limits, payload fencing.
- **Store/runner:** duplicate tick cannot start same slot; restart resumes pending once; interrupted session creation does not duplicate; permission revocation pauses; target archived/deleted behavior; 3 failures auto-pause; retention pruning.
- **Integration with fake model:** schedule creates session in place and receives prompt; existing session gets follow-up/steer; read-only blocks bash/write; standard allows normal edit/read but parks/denies destructive action with approval flow; full allows explicitly; tool report marks done; archived session skipped.
- **Page:** create/edit/pause/resume/run/delete; preview times; webhook panel secret shown once/rotation; run list/filter/detail; mobile sheet; no secret rendered.
- **Hot-swap probe:** apply plugin facets anew; no timers/listeners leak; old generation collected.

---

## 5. Resolved decisions

- **Shipping:** two batches. Batch 1 is the standalone Automations plugin (schedules, webhooks, runs, UI, agent tools, guardrails; no Threads dependency). Batch 2 is Threads integration plus all previously deferred features.
- **Plugin name:** `automations` (`plugins/automations/`, tool namespace `automations__tools`, route base `/x/automations/`).
- **Agent-created automations:** save immediately under the agent/session's ownership, not drafts. Agents cannot create webhooks/read secrets/pause all; recurring agent automations expire after 30 days; default target is the calling session; agents cannot elevate to `full`.
- **Tool default:** `standard` for human-created scheduled/manual automations (normal work + destructive-action guardrail), `read` for webhook/file/MCP event automations until explicitly raised, `full` only by explicit person choice with warning.
- **Destructive guardrail:** `standard` runs use a `beforeTool` gate; default `ask` parks the call for owner approval (`waiting_for_approval`, 24h timeout), with `deny` as an alternative; guardrail is best-effort policy, not an OS sandbox.
- **Pause-all:** global owner-only pause plus per-place pause for place admins; `Run now` remains available as an explicit manual override to people with Edit.
- **Ownership:** runs act as their owner/creator, checked again every run; edits do not silently change `actsAs`; changing who a run acts as is explicit and shown in the UI.
- **Batch 2 sequencing:** Threads integration first, then the deferred extras. Threads behavior follows the recommended rule (failures/needs-attention and completed explicit one-session runs; generic scheduled runs leave snooze alone).

---

## 6. Sources

- T3 Code docs — Settings and project overrides / Scheduled tasks and webhooks: <https://t3.codes/docs/project-settings> (source: <https://github.com/pingdotgg/t3code/blob/main/docs/user/project-settings.md>)
- Orca docs — Scheduled automations: <https://orca.dev/docs/cli/automations>
- Claude Code docs — Automate work with scheduled tasks: <https://code.claude.com/docs/en/routines>
- ChatGPT docs — Scheduled tasks & automations: <https://learn.chatgpt.com/docs/automations.md>
- Cursor docs — Automations: <https://cursor.com/docs/cloud-agent/automations>
- Pi Roam community plugins:
  - `superdao.automations`: <https://github.com/T3-Venture-Labs-Limited/pi-roam-plugins/tree/main/automations>
  - `badlogic.automation`: <https://github.com/badlogic/pi-roam-automation>; fork `dbachelder.automation`: <https://github.com/dbachelder/pi-roam-automation>
  - `atlas.schedule`: <https://github.com/PepijnSenders/pi-roam-plugins/tree/main/schedule>
  - `rcarmo.scheduler`: <https://github.com/rcarmo/pi-roam-plugins/tree/main/plugins/scheduler>
  - `local.schedules` / `local.mcp-events`: <https://github.com/jan-bures/pi-roam-plugins>
  - `ram4.automations`: <https://github.com/ram4-dev/rstack-pi-roam-plugins/tree/main/plugins/pi-automations>
  - `nothumanwork.scheduled`: <https://github.com/thehumanworks/pi-roam-plugins/tree/main/scheduled-tasks>
  - `roam.task`: <https://github.com/larrying/pi-roam/tree/main/plugin>
  - `raftel.routines`: <https://github.com/monk3yd/pi-roam-routines>; `thermoloop`: <https://github.com/Vzlentin/thermoloop>; `souliane.loops`: <https://github.com/souliane/pi-roam-factory/tree/main/plugins/loops>
  - Pi Roam Directory (523 community plugins; Automation & Scheduling category): <https://github.com/exomoon0/pi-roam-directory>
  - Awesome Pi Roam Plugins: <https://github.com/Zhuocheng-Lang/awesome-pi-roam-plugins>
- Pi Roam plugin docs (local install): `docs/writing-plugins.md`, `docs/plugins.md`, `docs/sessions.md`, `docs/recipes.md`
