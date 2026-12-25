// The automations store on the server: one table per automation, its runs, pending messages, seen webhook keys,
// global/place pause flags. The server's timer and webhook route write here; the API and tools call thing methods.

import {
	and,
	arr,
	bool,
	Caller,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	gt,
	inArray,
	int,
	invalid,
	json,
	lte,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	query,
	SessionId,
	str,
	type Tx,
	union,
	uuidv7,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { computerZone } from "./clock.ts";
import {
	AutomationId,
	DEFAULT_TARGET,
	FIRST_LIMITS,
	type Guardrail,
	LastRun,
	type OffReason,
	OffReason as OffReasonSchema,
	type RunNote,
	RunRow,
	type RunSource,
	type RunStatus,
	RunStatus as RunStatusSchema,
	Settings,
	Settings as SettingsSchema,
	type ToolPolicy,
	type Trigger,
} from "./contract.ts";
import { notifyFailure } from "./notify.ts";
import { ModelOrNull, PendingMessage, RunNoteSchema, StoredAutomation } from "./own.ts";
import { automationsPlugin } from "./plugin.ts";
import { renderPrompt, renderTitle, sampleWebhookEvent, scheduleEvent, type TriggerEvent } from "./prompt.ts";
import { nextAfter, ScheduleError, validateRule } from "./schedule.ts";

const AutomationColumn = str<AutomationId>();
const RunSourceColumn = str<RunSource>();
const RunStatusColumn = str<RunStatus>();
const _ToolPolicyColumn = str<ToolPolicy>();
const _GuardrailColumn = str<Guardrail>();
const OffReasonColumn = str<OffReason>();
const SourceKindColumn = str<"schedule" | "webhook">();
const SessionColumn = str<SessionId>();
const WorkspaceColumn = str<WorkspaceId>();

/** One row per automation. */
export const Automations = automationsPlugin.table("automations", {
	version: 1,
	columns: {
		automation: AutomationColumn,
		workspace: WorkspaceColumn,
		name: str(),
		settings: json(Settings, { version: 1 }),
		sourceKind: SourceKindColumn,
		enabled: bool(),
		off: OffReasonColumn,
		failures: int(),
		nextAt: EpochMs,
		actsAs: json(Caller, { version: 1 }),
		secret: str(),
		secretHint: str(),
		session: SessionColumn,
		sessionModel: json(ModelOrNull, { version: 1 }),
		last: json(union([LastRun, nul()]), { version: 1 }),
		expiresAt: EpochMs,
	},
	key: ["automation"],
	indexes: { by_due: ["enabled", "nextAt"], by_workspace: ["workspace"] },
});

/** One row per run. */
export const Runs = automationsPlugin.table("runs", {
	version: 1,
	columns: {
		automation: AutomationColumn,
		run: str(),
		at: EpochMs,
		startedAt: EpochMs,
		dueAt: EpochMs,
		source: RunSourceColumn,
		status: RunStatusColumn,
		reason: str(),
		error: str(),
		summary: str(),
		session: SessionColumn,
		manual: bool(),
		endedAt: EpochMs,
	},
	key: ["automation", "run"],
	indexes: { newest: ["automation", "at"], by_at: ["at"] },
});

/** One row per pending message (delivery outbox). */
export const Pending = automationsPlugin.table("pending", {
	version: 1,
	columns: {
		automation: AutomationColumn,
		run: str(),
		text: str(),
		title: str(),
		note: json(RunNoteSchema, { version: 1 }),
		making: EpochMs,
	},
	key: ["automation", "run"],
});

/** Webhook events waiting in a coalesce window, latest payload wins. */
export const Coalesced = automationsPlugin.table("coalesced", {
	version: 1,
	columns: {
		automation: AutomationColumn,
		key: str(),
		run: str(),
		text: str(),
		title: str(),
		note: json(RunNoteSchema, { version: 1 }),
		summary: str(),
		dueAt: EpochMs,
		receivedAt: EpochMs,
	},
	key: ["automation", "key"],
	indexes: { by_due: ["dueAt"] },
});

/** Webhook events seen for dedupe; pruned after 7 days. */
export const Seen = automationsPlugin.table("seen", {
	version: 1,
	columns: { automation: AutomationColumn, key: str(), at: EpochMs },
	key: ["automation", "key"],
	indexes: { by_at: ["at"] },
});

/** Flag rows: `paused` for global pause, `place:<id>` for per-place pause. */
export const Flags = automationsPlugin.table("flags", {
	version: 1,
	columns: { flag: str(), on: bool() },
	key: ["flag"],
});

/** Live list of automations, next first. */
const AllAutomations = query(Automations).orderBy((row) => row.nextAt, "asc");
/** Live list of newest runs. */
const NewestRuns = query(Runs).orderBy((row) => row.at, "desc");

/** The store's own API: values are live; methods are transactions. */
export const AutomationStore = automationsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		rows: arr(StoredAutomation),
		runs: arr(RunRow),
		paused: bool(),
		placePauses: arr(obj({ workspace: WorkspaceColumn, paused: bool() })),
		/** One automation by id, or null. */
		get: method(obj({ automation: AutomationId }), union([StoredAutomation, nul()])),
		/** Creates the row (idempotent by automation id). */
		create: method(
			obj({
				automation: AutomationId,
				workspace: WorkspaceId,
				name: str(),
				settings: SettingsSchema,
				enabled: bool(),
				actsAs: Caller,
				expiresAt: opt(EpochMs),
			}),
			StoredAutomation,
		),
		/** Changes settings and who runs act as. */
		change: method(
			obj({
				automation: AutomationId,
				name: opt(str()),
				settings: SettingsSchema,
				actsAs: Caller,
				expiresAt: opt(EpochMs),
			}),
			StoredAutomation,
		),
		/** Switches on/off and records why off. */
		switchOn: method(
			obj({
				automation: AutomationId,
				on: bool(),
				off: OffReasonSchema,
				actsAs: opt(Caller),
				expiresAt: opt(EpochMs),
			}),
			StoredAutomation,
		),
		/** Updates the displayed name (from the things layer after make). */
		setName: method(obj({ automation: AutomationId, name: str() }), nul()),
		/** Stores the secret vault token and hint. */
		keepSecret: method(obj({ automation: AutomationId, token: str(), hint: str() })),
		/** Removes an automation and all its rows. Safe to repeat. */
		remove: method(obj({ automation: AutomationId })),
		/** Advances due schedules and creates pending runs. Returns the new runs. */
		claimDue: method(obj({ now: EpochMs, limit: int({ min: 1, max: 100 }) }), arr(RunRow)),
		/** Flushes coalesced webhook windows whose time has come. */
		flushCoalesced: method(obj({ now: EpochMs, limit: int({ min: 1, max: 100 }) }), arr(RunRow)),
		/** Turns off enabled agent automations whose 30-day expiry has passed. */
		expire: method(obj({ now: EpochMs }), int({ min: 0 })),
		/** Running runs old enough to reconcile when their worker report was lost. */
		staleRuns: method(obj({ before: EpochMs, limit: int({ min: 1, max: 100 }) }), arr(RunRow)),
		/** Starts one manual run now (past schedule, limits and pause state). */
		startManual: method(obj({ automation: AutomationId, payload: opt(str()) }), RunRow),
		/** Starts a webhook run (checks pause, enabled, rate, dedupe). */
		startWebhook: method(
			obj({
				automation: AutomationId,
				eventId: str(),
				eventType: opt(str()),
				data: str(),
				summary: str(),
				bytes: int(),
				receivedAt: EpochMs,
				dedupeKey: opt(str()),
				coalesceKey: opt(str()),
			}),
			obj({
				kind: oneOf("started", "coalesced", "skipped", "duplicate", "paused", "off", "rate", "gone"),
				run: union([RunRow, nul()]),
			}),
		),
		/** Pending messages, oldest first. */
		pending: method(obj({ limit: int({ min: 1, max: 50 }) }), arr(PendingMessage)),
		/** Marks a pending run delivered and deletes its message. */
		markDelivered: method(obj({ automation: AutomationId, run: str(), session: SessionId })),
		/** Settles a run's outcome and updates failures/last. Returns whether the automation was auto-paused. */
		settle: method(
			obj({
				automation: AutomationId,
				run: str(),
				status: RunStatusSchema,
				reason: str(),
				error: str(),
				summary: str(),
				endedAt: EpochMs,
			}),
			obj({ off: bool() }),
		),
		/** Newest runs of one automation. */
		runsFor: method(obj({ automation: AutomationId, limit: int({ min: 1, max: 100 }) }), arr(RunRow)),
		/** Pause global / a place; checks no caller (called by trusted things methods). */
		setPaused: method(obj({ paused: bool() })),
		setPlacePaused: method(obj({ workspace: WorkspaceId, paused: bool() })),
		/** Whether global or this place is paused. */
		isPaused: method(obj({ workspace: WorkspaceId }), bool()),
		/** Prunes old runs and seen keys. */
		tidy: method(obj({ now: EpochMs })),
		/** Whether the input settings are runnable now (validates trigger). */
		validate: method(obj({ settings: SettingsSchema }), str()),
	},
});

/** The largest run history kept per automation. */
const _KEPT_RUNS = 500;
const KEPT_DAYS = 90;
const SEEN_DAYS = 7;
const FAILURES_OFF = 3;
const FLAG_PAUSED = "paused";
const placeFlag = (workspace: WorkspaceId): string => `place:${workspace}`;

/** Parse a payload string for a manual test event. */
function payloadOf(text: string | undefined): unknown {
	if (text === undefined || text.trim() === "") return undefined;
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

/** Which zone to describe a schedule in. */
function displayZone(trigger: Trigger): string {
	if (trigger.kind === "schedule" && (trigger.rule.kind === "fixed" || trigger.rule.kind === "cron"))
		return trigger.rule.timeZone;
	return computerZone();
}

/** Serves the store on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve<typeof AutomationStore>(AutomationStore, (_params, self) => {
		const automations = self.table(Automations);
		const runs = self.table(Runs);
		const pending = self.table(Pending);
		const coalesced = self.table(Coalesced);
		const seen = self.table(Seen);
		const flags = self.table(Flags);
		const all = self.query(automations, AllAutomations, 1_000);
		const newestRuns = self.query(runs, NewestRuns, 500);
		const pausedRow = self.query(
			flags,
			query(Flags).where((row) => eq(row.flag, FLAG_PAUSED)),
			1,
		);
		const places = self.query(
			flags,
			query(Flags).orderBy((row) => row.flag, "asc"),
			1_000,
		);
		const _runtime = self.registry(ServerRuntime);

		const rowsValue = () => self.derive([all], ([rows]) => rows);
		const runsValue = () => self.derive([newestRuns], ([rows]) => rows);
		const pausedValue = () => self.derive([pausedRow], ([rows]) => rows[0]?.on ?? false);
		const placesValue = () =>
			self.derive([places], ([rows]) =>
				rows.flatMap((row) =>
					row.flag.startsWith("place:")
						? [{ workspace: row.flag.slice("place:".length) as WorkspaceId, paused: row.on }]
						: [],
				),
			);

		const rowOf = async (tx: Tx, automation: AutomationId): Promise<StoredAutomation | undefined> =>
			await tx.get(automations, { automation });

		const nextTime = (settings: Settings, fromMs: number): number => {
			if (settings.trigger.kind !== "schedule") return 0;
			try {
				return nextAfter(settings.trigger.rule, fromMs, computerZone()) ?? 0;
			} catch (error) {
				if (error instanceof ScheduleError) return 0;
				throw error;
			}
		};

		const settleFailure = (
			row: StoredAutomation,
			status: RunStatus,
			failures: number,
		): { failures: number; enabled: boolean; off: OffReason } => {
			if (status !== "failed") return { failures: 0, enabled: row.enabled, off: row.off };
			const next = failures + 1;
			if (next >= FAILURES_OFF) return { failures: next, enabled: false, off: "failures" };
			return { failures: next, enabled: row.enabled, off: row.off };
		};

		const advanceAfter = (
			rule: Extract<Trigger, { kind: "schedule" }>["rule"],
			dueAt: number,
			now: number,
		): number => {
			try {
				if (rule.kind === "interval") {
					let cursor = dueAt;
					for (let i = 0; i < 100_000; i += 1) {
						const next = nextAfter(rule, cursor, computerZone());
						if (next === null) return 0;
						if (next > now) return next;
						cursor = next;
					}
					return 0;
				}
				return nextAfter(rule, Math.max(dueAt, now - 1), computerZone()) ?? 0;
			} catch {
				return 0;
			}
		};

		/** Inserts a run and its pending message; returns the run row. Calls inside `tx`. */
		const insertRun = async (
			tx: Tx,
			row: StoredAutomation,
			options: {
				run: string;
				at: number;
				dueAt: number;
				source: RunSource;
				manual: boolean;
				event: TriggerEvent;
				text: string;
				title: string;
				note: RunNote;
			},
		): Promise<RunRow> => {
			const run: RunRow = {
				automation: row.automation,
				run: options.run,
				at: options.at as EpochMs,
				startedAt: 0 as EpochMs,
				dueAt: options.dueAt as EpochMs,
				source: options.source,
				status: "pending",
				reason: "",
				error: "",
				summary: options.event.summary,
				session: "" as SessionId,
				manual: options.manual,
				endedAt: 0 as EpochMs,
			};
			tx.put(runs, run);
			tx.put(pending, {
				automation: row.automation,
				run: options.run,
				text: options.text,
				title: options.title,
				note: options.note,
				making: 0 as EpochMs,
			});
			return run;
		};

		/** Turns one coalesced webhook row into a run (or a skipped run). */
		const flushCoalescedRow = async (
			tx: Tx,
			row: {
				automation: AutomationId;
				key: string;
				run: string;
				text: string;
				title: string;
				note: RunNote;
				summary: string;
				dueAt: EpochMs;
				receivedAt: EpochMs;
			},
		): Promise<RunRow> => {
			const automationRow = await rowOf(tx, row.automation);
			tx.delete(coalesced, { automation: row.automation, key: row.key });
			let status: RunStatus = "pending";
			let reason = "";
			if (automationRow === undefined) {
				status = "skipped";
				reason = "gone";
			} else if (!automationRow.enabled) {
				status = "skipped";
				reason = "off";
			} else {
				const globalPaused = (await tx.get(flags, { flag: FLAG_PAUSED }))?.on ?? false;
				const placePaused = (await tx.get(flags, { flag: placeFlag(automationRow.workspace) }))?.on ?? false;
				if (globalPaused || placePaused) {
					status = "skipped";
					reason = "paused";
				}
			}
			const run: RunRow = {
				automation: row.automation,
				run: row.run,
				at: row.dueAt,
				startedAt: 0 as EpochMs,
				dueAt: row.dueAt,
				source: "webhook",
				status,
				reason,
				error: "",
				summary: row.summary,
				session: "" as SessionId,
				manual: false,
				endedAt: (status === "pending" ? 0 : row.dueAt) as EpochMs,
			};
			tx.put(runs, run);
			if (status === "pending")
				tx.put(pending, {
					automation: row.automation,
					run: row.run,
					text: row.text,
					title: row.title,
					note: row.note,
					making: 0 as EpochMs,
				});
			if (automationRow !== undefined)
				tx.update(
					automations,
					{ automation: row.automation },
					{
						last: {
							run: run.run,
							at: run.at,
							status: run.status,
							reason: run.reason,
							session: run.session,
						},
					},
				);
			return run;
		};

		return {
			rows: rowsValue(),
			runs: runsValue(),
			paused: pausedValue(),
			placePauses: placesValue(),
			get: ({ automation }, ctx) => self.tx(async (tx) => (await rowOf(tx, automation)) ?? null, ctx),
			create: ({ automation, workspace, name, settings, enabled, actsAs, expiresAt }, ctx) =>
				self.tx(async (tx) => {
					const existing = await rowOf(tx, automation);
					if (existing !== undefined) return existing;
					const now = epochNow();
					const nextAt = enabled ? nextTime(settings, now) : 0;
					const row: StoredAutomation = {
						automation,
						workspace,
						name,
						settings,
						sourceKind: settings.trigger.kind,
						enabled,
						off: "",
						failures: 0,
						nextAt: nextAt as EpochMs,
						actsAs,
						secret: "",
						secretHint: "",
						session: "" as SessionId,
						sessionModel: null,
						last: null,
						expiresAt: (expiresAt ?? 0) as EpochMs,
					};
					tx.put(automations, row);
					return row;
				}, ctx),
			change: ({ automation, name, settings, actsAs, expiresAt }, ctx) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, automation);
					if (row === undefined) throw invalid("args", "automations: this automation is gone");
					const enabled = row.enabled;
					const triggerChanged = JSON.stringify(row.settings.trigger) !== JSON.stringify(settings.trigger);
					const nextAt = enabled && triggerChanged ? nextTime(settings, epochNow()) : row.nextAt;
					const nextName = name ?? row.name;
					const updated: StoredAutomation = {
						...row,
						name: nextName,
						settings,
						actsAs,
						nextAt: nextAt as EpochMs,
						...(expiresAt === undefined ? {} : { expiresAt }),
					};
					tx.put(automations, updated);
					return updated;
				}, ctx),
			switchOn: ({ automation, on, off, actsAs, expiresAt }, ctx) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, automation);
					if (row === undefined) throw invalid("args", "automations: this automation is gone");
					const nextAt = on ? nextTime(row.settings, epochNow()) : 0;
					const updated: StoredAutomation = {
						...row,
						enabled: on,
						off,
						nextAt: nextAt as EpochMs,
						failures: on ? 0 : row.failures,
						...(actsAs === undefined ? {} : { actsAs }),
						...(expiresAt === undefined ? {} : { expiresAt }),
					};
					tx.put(automations, updated);
					return updated;
				}, ctx),
			setName: ({ automation, name }, ctx) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, automation);
					if (row !== undefined && row.name !== name) tx.update(automations, { automation }, { name });
					return null;
				}, ctx),
			keepSecret: ({ automation, token, hint }, ctx) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, automation);
					if (row === undefined) return null;
					tx.update(automations, { automation }, { secret: token, secretHint: hint });
					return null;
				}, ctx),
			remove: ({ automation }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(automations, { automation });
					tx.deleteWhere(runs, (row) => eq(row.automation, automation));
					tx.deleteWhere(pending, (row) => eq(row.automation, automation));
					tx.deleteWhere(coalesced, (row) => eq(row.automation, automation));
					tx.deleteWhere(seen, (row) => eq(row.automation, automation));
					return null;
				}, ctx),
			expire: ({ now }, ctx) =>
				self.tx(async (tx) => {
					const due = await tx.page(
						automations,
						query(Automations).where((row) =>
							and(eq(row.enabled, true), gt(row.expiresAt, 0 as EpochMs), lte(row.expiresAt, now as EpochMs)),
						),
						100,
					);
					for (const row of due.items)
						tx.update(
							automations,
							{ automation: row.automation },
							{ enabled: false, off: "expired" as OffReason, nextAt: 0 as EpochMs },
						);
					return due.items.length;
				}, ctx),
			flushCoalesced: ({ now, limit }, ctx) =>
				self.tx(async (tx) => {
					const due = await tx.page(
						coalesced,
						query(Coalesced)
							.where((row) => lte(row.dueAt, now as EpochMs))
							.orderBy((row) => row.dueAt, "asc"),
						limit,
					);
					const made: RunRow[] = [];
					for (const row of due.items) made.push(await flushCoalescedRow(tx, row));
					return made;
				}, ctx),
			staleRuns: ({ before, limit }, ctx) =>
				self.tx(async (tx) => {
					const page = await tx.page(
						runs,
						query(Runs)
							.where((row) =>
								and(
									eq(row.status, "running"),
									gt(row.startedAt, 0 as EpochMs),
									lte(row.startedAt, before as EpochMs),
								),
							)
							.orderBy((row) => row.startedAt, "asc"),
						limit,
					);
					return page.items;
				}, ctx),
			claimDue: ({ now, limit }, ctx) =>
				self.tx(async (tx) => {
					const globalPaused = (await tx.get(flags, { flag: FLAG_PAUSED }))?.on ?? false;
					const placeOff = async (workspace: WorkspaceId) =>
						(await tx.get(flags, { flag: placeFlag(workspace) }))?.on ?? false;
					const due = await tx.page(
						automations,
						query(Automations)
							.where((row) =>
								and(eq(row.enabled, true), gt(row.nextAt, 0 as EpochMs), lte(row.nextAt, now as EpochMs)),
							)
							.orderBy((row) => row.nextAt, "asc"),
						limit,
					);
					const made: RunRow[] = [];
					for (const row of due.items) {
						const trigger = row.settings.trigger;
						if (trigger.kind !== "schedule") {
							tx.update(automations, { automation: row.automation }, { nextAt: 0 as EpochMs });
							continue;
						}
						const dueAt = row.nextAt;
						const lateHours = Math.max(0, now - dueAt) / 3_600_000;
						const paused = globalPaused || (await placeOff(row.workspace));
						const nextAt = advanceAfter(trigger.rule, dueAt, now);
						const active = await tx.page(
							runs,
							query(Runs).where((each) =>
								and(
									eq(each.automation, row.automation),
									inArray(each.status, ["pending", "running", "waiting_for_approval"]),
								),
							),
							1,
						);
						if (active.items.length > 0 && !paused) {
							tx.update(automations, { automation: row.automation }, { nextAt: nextAt as EpochMs });
							tx.put(runs, {
								automation: row.automation,
								run: `slot-${dueAt}`,
								at: dueAt as EpochMs,
								startedAt: 0 as EpochMs,
								dueAt: dueAt as EpochMs,
								source: "schedule",
								status: "skipped" as RunStatus,
								reason: "overlap",
								error: "",
								summary: "",
								session: "" as SessionId,
								manual: false,
								endedAt: dueAt as EpochMs,
							});
							continue;
						}
						if (paused) {
							tx.update(automations, { automation: row.automation }, { nextAt: nextAt as EpochMs });
							tx.put(runs, {
								automation: row.automation,
								run: `slot-${dueAt}`,
								at: dueAt as EpochMs,
								startedAt: 0 as EpochMs,
								dueAt: dueAt as EpochMs,
								source: "schedule",
								status: "skipped" as RunStatus,
								reason: "paused",
								error: "",
								summary: "",
								session: "" as SessionId,
								manual: false,
								endedAt: dueAt as EpochMs,
							});
							continue;
						}
						if (lateHours > row.settings.limits.catchUpHours) {
							tx.update(automations, { automation: row.automation }, { nextAt: nextAt as EpochMs });
							tx.put(runs, {
								automation: row.automation,
								run: `slot-${dueAt}`,
								at: dueAt as EpochMs,
								startedAt: 0 as EpochMs,
								dueAt: dueAt as EpochMs,
								source: "schedule",
								status: "skipped" as RunStatus,
								reason: "missed",
								error: "",
								summary: "",
								session: "" as SessionId,
								manual: false,
								endedAt: dueAt as EpochMs,
							});
							continue;
						}
						const event = scheduleEvent(dueAt, now, false, displayZone(trigger));
						const note: RunNote = {
							automation: row.automation,
							name: row.name,
							run: `slot-${dueAt}`,
							source: "schedule",
							tools: row.settings.target.tools,
							guardrail: row.settings.target.guardrail,
							test: false,
						};
						const text = renderPrompt({
							automation: {
								name: row.name,
								prompt: row.settings.prompt,
								maxEventChars: 12_000,
							},
							event,
						});
						const title = renderTitle(row.settings.target.title, {
							automation: { name: row.name, prompt: row.settings.prompt, maxEventChars: 12_000 },
							event,
						});
						const madeRow = await insertRun(tx, row, {
							run: `slot-${dueAt}`,
							at: dueAt,
							dueAt,
							source: "schedule",
							manual: false,
							event,
							text,
							title,
							note,
						});
						tx.update(
							automations,
							{ automation: row.automation },
							{
								nextAt: nextAt as EpochMs,
								last: {
									run: madeRow.run,
									at: madeRow.at,
									status: madeRow.status,
									reason: madeRow.reason,
									session: madeRow.session,
								},
							},
						);
						made.push(madeRow);
					}
					return made;
				}, ctx),
			startManual: ({ automation, payload }, ctx) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, automation);
					if (row === undefined) throw invalid("args", "automations: this automation is gone");
					const now = epochNow();
					const parsed = payloadOf(payload);
					const event =
						row.settings.trigger.kind === "webhook"
							? sampleWebhookEvent(parsed, now)
							: scheduleEvent(now, now, true, displayZone(row.settings.trigger));
					const runId = uuidv7();
					const note: RunNote = {
						automation: row.automation,
						name: row.name,
						run: runId,
						source: "manual",
						tools: row.settings.target.tools,
						guardrail: row.settings.target.guardrail,
						test: true,
					};
					const text = renderPrompt({
						automation: { name: row.name, prompt: row.settings.prompt, maxEventChars: 12_000 },
						event,
					});
					const title = renderTitle(row.settings.target.title, {
						automation: { name: row.name, prompt: row.settings.prompt, maxEventChars: 12_000 },
						event,
					});
					const run = await insertRun(tx, row, {
						run: runId,
						at: now,
						dueAt: now,
						source: "manual",
						manual: true,
						event,
						text,
						title,
						note,
					});
					tx.update(
						automations,
						{ automation: row.automation },
						{
							last: {
								run: run.run,
								at: now as EpochMs,
								status: run.status,
								reason: "",
								session: "" as SessionId,
							},
						},
					);
					return run;
				}, ctx),
			startWebhook: (
				{ automation, eventId, eventType, data, summary, bytes, receivedAt, dedupeKey, coalesceKey },
				ctx,
			) =>
				self.tx(async (tx) => {
					const row = await rowOf(tx, automation);
					if (row === undefined) return { kind: "gone", run: null };
					if (!row.enabled) return { kind: "off", run: null };
					const globalPaused = (await tx.get(flags, { flag: FLAG_PAUSED }))?.on ?? false;
					const placePaused = (await tx.get(flags, { flag: placeFlag(row.workspace) }))?.on ?? false;
					if (globalPaused || placePaused) return { kind: "paused", run: null };
					if (dedupeKey !== undefined && dedupeKey !== "") {
						const key = `${dedupeKey}`;
						const seenRow = await tx.get(seen, { automation, key });
						if (seenRow !== undefined && receivedAt - seenRow.at < SEEN_DAYS * 86_400_000)
							return { kind: "duplicate", run: null };
					}
					const oneHourAgo = receivedAt - 3_600_000;
					const recent = await tx.page(
						runs,
						query(Runs)
							.where((rowRun) =>
								and(
									eq(rowRun.automation, automation),
									eq(rowRun.source, "webhook"),
									gt(rowRun.at, oneHourAgo as EpochMs),
								),
							)
							.orderBy((rowRun) => rowRun.at, "desc"),
						row.settings.limits.perHour + 1,
					);
					if (recent.items.length >= row.settings.limits.perHour) return { kind: "rate", run: null };
					let parsed: Record<string, unknown> = {};
					try {
						const value = JSON.parse(data);
						if (typeof value === "object" && value !== null && !Array.isArray(value))
							parsed = value as Record<string, unknown>;
						else parsed = { body: value };
					} catch {
						parsed = { body: data };
					}
					const event: TriggerEvent = {
						source: "webhook",
						eventId,
						data: parsed,
						summary,
						bytes,
						receivedAt,
						...(eventType === undefined ? {} : { eventType }),
					};
					const runId = uuidv7();
					const note: RunNote = {
						automation,
						name: row.name,
						run: runId,
						source: "webhook",
						tools: row.settings.target.tools,
						guardrail: row.settings.target.guardrail,
						test: false,
					};
					const text = renderPrompt({
						automation: { name: row.name, prompt: row.settings.prompt, maxEventChars: 12_000 },
						event,
					});
					const title = renderTitle(row.settings.target.title, {
						automation: { name: row.name, prompt: row.settings.prompt, maxEventChars: 12_000 },
						event,
					});
					if (coalesceKey !== undefined && coalesceKey !== "" && row.settings.trigger.kind === "webhook") {
						const seconds = row.settings.trigger.coalesceSeconds ?? 120;
						const flipped = await tx.get(coalesced, { automation, key: coalesceKey });
						if (flipped !== undefined && flipped.dueAt > receivedAt) {
							tx.put(coalesced, { ...flipped, text, title, note, summary });
							return { kind: "coalesced", run: null };
						}
						if (flipped !== undefined) await flushCoalescedRow(tx, flipped);
						tx.put(coalesced, {
							automation,
							key: coalesceKey,
							run: runId,
							text,
							title,
							note,
							summary,
							dueAt: (receivedAt + seconds * 1_000) as EpochMs,
							receivedAt: receivedAt as EpochMs,
						});
						return { kind: "coalesced", run: null };
					}
					const run = await insertRun(tx, row, {
						run: runId,
						at: receivedAt,
						dueAt: 0 as EpochMs,
						source: "webhook",
						manual: false,
						event,
						text,
						title,
						note,
					});
					if (dedupeKey !== undefined && dedupeKey !== "")
						tx.put(seen, { automation, key: dedupeKey, at: receivedAt });
					tx.update(
						automations,
						{ automation },
						{
							last: { run: run.run, at: receivedAt, status: run.status, reason: "", session: "" as SessionId },
						},
					);
					return { kind: "started", run };
				}, ctx),
			pending: ({ limit }, ctx) =>
				self.tx(async (tx) => {
					const page = await tx.page(
						pending,
						query(Pending).orderBy((row) => row.making, "asc"),
						limit,
					);
					return page.items;
				}, ctx),
			markDelivered: ({ automation, run, session }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(pending, { automation, run });
					tx.update(runs, { automation, run }, { status: "running", session, startedAt: Date.now() as EpochMs });
					const row = await rowOf(tx, automation);
					if (row !== undefined) {
						tx.update(
							automations,
							{ automation },
							{
								session,
								last: row.last === null ? null : { ...row.last, session, status: "running" },
							},
						);
					}
					return null;
				}, ctx),
			settle: async ({ automation, run, status, reason, error, summary, endedAt }, ctx) => {
				const result = await self.tx(async (tx) => {
					const row = await rowOf(tx, automation);
					const runRow = await tx.get(runs, { automation, run });
					const session = runRow?.session ?? ("" as SessionId);
					tx.update(runs, { automation, run }, { status, reason, error, summary, endedAt });
					if (row === undefined) return { off: false, name: "" };
					const next = settleFailure(row, status, row.failures);
					tx.update(
						automations,
						{ automation },
						{
							failures: next.failures,
							enabled: next.enabled,
							off: next.off,
							last: { run, at: endedAt, status, reason, session },
						},
					);
					return { off: !next.enabled && next.off === "failures", name: row.name };
				}, ctx);
				if (status === "failed") notifyFailure(result.name, result.off, error !== "" ? error : reason);
				return { off: result.off };
			},

			runsFor: ({ automation, limit }, ctx) =>
				self.tx(
					async (tx) =>
						(
							await tx.page(
								runs,
								query(Runs)
									.where((row) => eq(row.automation, automation))
									.orderBy((row) => row.at, "desc"),
								limit,
							)
						).items,
					ctx,
				),
			setPaused: ({ paused }, ctx) =>
				self.tx(async (tx) => {
					tx.put(flags, { flag: FLAG_PAUSED, on: paused });
					return null;
				}, ctx),
			setPlacePaused: ({ workspace, paused }, ctx) =>
				self.tx(async (tx) => {
					tx.put(flags, { flag: placeFlag(workspace), on: paused });
					return null;
				}, ctx),
			isPaused: ({ workspace }, ctx) =>
				self.tx(async (tx) => {
					const global = (await tx.get(flags, { flag: FLAG_PAUSED }))?.on ?? false;
					if (global) return true;
					return (await tx.get(flags, { flag: placeFlag(workspace) }))?.on ?? false;
				}, ctx),
			tidy: ({ now }, ctx) =>
				self.tx(async (tx) => {
					const old = now - KEPT_DAYS * 86_400_000;
					// Time prune: runs older than KEPT_DAYS are deleted.
					tx.deleteWhere(runs, (row) => lte(row.at, old as EpochMs));
					tx.deleteWhere(seen, (row) => lte(row.at, (now - SEEN_DAYS * 86_400_000) as EpochMs));
					tx.deleteWhere(coalesced, (row) => lte(row.receivedAt, (now - SEEN_DAYS * 86_400_000) as EpochMs));
					return null;
				}, ctx),
			validate: async ({ settings }) => {
				if (settings.prompt.trim() === "") return "prompt is empty";
				if (settings.target.mode === "existing_session" && settings.target.session === "")
					return "existing session target needs a session";
				if (settings.trigger.kind === "schedule") {
					try {
						validateRule(settings.trigger.rule);
					} catch (error) {
						if (error instanceof ScheduleError) return error.message;
						throw error;
					}
				} else {
					if (settings.trigger.filters.length > 20) return "too many filters";
					for (const filter of settings.trigger.filters) {
						if (filter.path.trim() === "") return "a webhook filter needs a path";
						if (filter.equals === undefined && filter.in === undefined)
							return `filter ${filter.path} needs equals or in`;
					}
					if (
						settings.trigger.auth !== "token" &&
						settings.trigger.auth !== "hmac-sha256" &&
						settings.trigger.auth !== "standard-webhooks" &&
						settings.trigger.auth !== "none"
					)
						return "unknown webhook auth";
				}
				return "";
			},
		};
	});
}

/** Validate a Settings shape for storage (pure). */
export function checkSettings(settings: Settings): void {
	if (settings.prompt.trim() === "") throw invalid("args", "automations: write a prompt");
	if (settings.target.mode === "existing_session" && settings.target.session === "")
		throw invalid("args", "automations: pick a session for an existing-session automation");
	if (settings.trigger.kind === "schedule") {
		try {
			validateRule(settings.trigger.rule);
			if (settings.trigger.rule.kind === "once" && Date.parse(settings.trigger.rule.at) <= Date.now())
				throw new ScheduleError("a once time must be in the future");
		} catch (error) {
			if (error instanceof ScheduleError) throw invalid("args", `automations: ${error.message}`);
			throw error;
		}
	} else {
		if (settings.trigger.filters.length > 20) throw invalid("args", "automations: too many webhook filters");
		for (const filter of settings.trigger.filters) {
			if (filter.path.trim() === "") throw invalid("args", "automations: a webhook filter needs a path");
			if (filter.equals === undefined && filter.in === undefined)
				throw invalid("args", `automations: filter ${filter.path} needs equals or in`);
		}
	}
}

/** Settings with defaults applied from partial input. */
export function normalizeSettings(input: Partial<Settings> & Pick<Settings, "trigger" | "prompt">): Settings {
	return {
		description: input.description ?? "",
		trigger: input.trigger,
		prompt: input.prompt,
		target: input.target ?? DEFAULT_TARGET,
		limits: input.limits ?? FIRST_LIMITS,
	};
}

/** A trigger summary for a row. */
export function summaryOfTrigger(trigger: Trigger): string {
	if (trigger.kind === "webhook") return "Webhook";
	return trigger.rule.kind;
}
