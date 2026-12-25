// The automations plugin's server side: its kinds, their methods, the pause switches, secrets and request types.

import { randomBytes } from "node:crypto";
import {
	type Caller,
	type Ctx,
	type EpochMs,
	type FacetHost,
	invalid,
	isChordError,
	type PiRoamPrincipal,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOf, ServerRuntime, serveRequestTypes, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { checkRights } from "./access.ts";
import { computerZone } from "./clock.ts";
import {
	type AutomationId,
	AutomationKind,
	DEFAULT_TARGET,
	defaultTrigger,
	FIRST_LIMITS,
	PlaceSwitchesKind,
	type Preview,
	type Settings,
	type SettingsChange,
	SwitchesKind,
	ToolApproval,
	type Trigger,
} from "./contract.ts";
import type { StoredAutomation } from "./own.ts";
import { HOOK_BASE } from "./own.ts";
import { renderPrompt, renderTitle, sampleWebhookEvent, scheduleEvent } from "./prompt.ts";
import { nextTimes, ScheduleError, validateRule, zoneOfTrigger } from "./schedule.ts";
import { AutomationStore, checkSettings } from "./store.ts";

const NOTHING: Settings = {
	description: "",
	trigger: defaultTrigger("UTC"),
	prompt: " ",
	target: DEFAULT_TARGET,
	limits: FIRST_LIMITS,
};

/** Applies a settings change over `base`. */
export function changed(base: Settings, change: SettingsChange): Settings {
	return {
		description: change.description ?? base.description,
		trigger: change.trigger ?? base.trigger,
		prompt: change.prompt ?? base.prompt,
		target: change.target ?? base.target,
		limits: change.limits ?? base.limits,
	};
}

/** Whether `caller` may run `settings` in `workspace`; a forbidden error becomes false, others are thrown. */
async function canRun(
	workspace: WorkspaceId,
	settings: Settings,
	caller: Caller,
	root: Ctx<PiRoamPrincipal>,
): Promise<boolean> {
	try {
		await checkRights(workspace, settings, caller, root);
		return true;
	} catch (error) {
		if (isChordError(error, "forbidden")) return false;
		throw error;
	}
}

/** Whether the trigger is internally runnable (even if no future time remains for a spent one-off). */
function checkRunnable(trigger: Trigger): void {
	if (trigger.kind !== "schedule") return;
	try {
		validateRule(trigger.rule);
	} catch (error) {
		if (error instanceof ScheduleError) throw invalid("args", `automations: ${error.message}`);
		throw error;
	}
}

/** Serves the automation kind and its stores. */
export function serveAutomation(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, AutomationKind, {
		implement: ({ thing, caller, self }) => {
			const store = self.get(AutomationStore, {});
			const runtime = self.registry(ServerRuntime);
			const asServer = <T>(fn: (root: Ctx<PiRoamPrincipal>) => Promise<T>, ctx: Ctx<PiRoamPrincipal>) =>
				runtime.value.host.root(fn, ctx);
			const rowNow = (rows: readonly StoredAutomation[]) => rows.find((row) => row.automation === thing);
			const asId = thing as AutomationId;
			return {
				settings: () => self.derive([store.rows], ([rows]) => rowNow(rows)?.settings ?? NOTHING),
				enabled: () => self.derive([store.rows], ([rows]) => rowNow(rows)?.enabled ?? false),
				status: () =>
					self.derive([store.rows, store.paused, store.placePauses], ([rows, paused, placePauses]) => {
						const row = rowNow(rows);
						const placePaused =
							row === undefined
								? false
								: (placePauses.find((p) => p.workspace === row.workspace)?.paused ?? false);
						return {
							nextAt: (row?.nextAt ?? 0) as import("@earendil-works/pi-roam/v1").EpochMs,
							failures: row?.failures ?? 0,
							off: row?.off ?? "",
							actsAs: row?.actsAs ?? { kind: "server" as const },
							hookPath: row?.settings.trigger.kind === "webhook" ? `${HOOK_BASE}/${thing}` : "",
							secretHint: row?.secretHint ?? "",
							session: (row?.session ?? "") as import("@earendil-works/pi-roam/v1").SessionId,
							paused: paused || placePaused,
							expiresAt: (row?.expiresAt ?? 0) as EpochMs,
						};
					}),
				change: async (change, ctx) => {
					const stored = await asServer(async (root) => {
						const row = (await store.get({ automation: asId }, root)) as StoredAutomation | null;
						if (row === null) throw invalid("args", "automations: this automation is gone");
						const settings = changed(row.settings, change);
						checkSettings(settings);
						const reaches = await canRun(row.workspace, settings, caller, root);
						await store.change(
							{
								automation: asId,
								settings,
								actsAs: caller,
								...(caller.kind === "person" ? { expiresAt: 0 as EpochMs } : {}),
							},
							root,
						);
						if (row.enabled && !reaches)
							await store.switchOn({ automation: asId, on: false, off: "approval" }, root);
						return row;
					}, ctx);
					void stored;
					return null;
				},
				switchOn: async ({ on }, ctx) => {
					if (on) {
						await asServer(async (root) => {
							const row = (await store.get({ automation: asId }, root)) as StoredAutomation | null;
							if (row === null) throw invalid("args", "automations: this automation is gone");
							checkSettings(row.settings);
							checkRunnable(row.settings.trigger);
							await checkRights(row.workspace, row.settings, caller, root);
						}, ctx);
					}
					await store.switchOn(
						{
							automation: asId,
							on,
							off: "",
							...(on ? { actsAs: caller } : {}),
							...(on && caller.kind === "person" ? { expiresAt: 0 as EpochMs } : {}),
						},
						ctx,
					);
					return null;
				},
				runNow: async ({ payload }, ctx) => {
					const row = await asServer(async (root) => {
						const found = (await store.get({ automation: asId }, root)) as StoredAutomation | null;
						if (found === null) throw invalid("args", "automations: this automation is gone");
						await checkRights(found.workspace, found.settings, found.actsAs, root);
						return found;
					}, ctx);
					void row;
					return await store.startManual(
						{
							automation: asId,
							...(payload === undefined ? {} : { payload: JSON.stringify(payload) }),
						},
						ctx,
					);
				},
				preview: async ({ change, payload }, ctx) => {
					const row = await asServer(async (root) => {
						const found = (await store.get({ automation: asId }, root)) as StoredAutomation | null;
						if (found === null) throw invalid("args", "automations: this automation is gone");
						return found;
					}, ctx);
					const settings = changed(row.settings, change ?? {});
					const now = Date.now();
					let problem = "";
					let times: string[] = [];
					let timeZone = computerZone();
					if (settings.trigger.kind === "schedule") {
						try {
							timeZone = zoneOfTrigger(settings.trigger, computerZone());
							times = nextTimes(settings.trigger.rule, now, 3, computerZone()).map((at) =>
								new Date(at).toISOString(),
							);
							if (times.length === 0) problem = "no future run with this schedule";
						} catch (error) {
							if (error instanceof ScheduleError) problem = error.message;
							else throw error;
						}
					}
					const event =
						settings.trigger.kind === "webhook"
							? sampleWebhookEvent(payload === undefined ? undefined : JSON.parse(JSON.stringify(payload)), now)
							: scheduleEvent(now, now, true, timeZone);
					const automation = {
						name: row.name,
						prompt: settings.prompt,
						maxEventChars: 12_000,
					};
					const preview: Preview = {
						prompt: renderPrompt({ automation, event }),
						title: renderTitle(settings.target.title, { automation, event }),
						next: times,
						timeZone,
						problem,
					};
					return preview;
				},
				newSecret: async (_args, ctx) => {
					const row = await asServer(async (root) => {
						const found = (await store.get({ automation: asId }, root)) as StoredAutomation | null;
						if (found === null) throw invalid("args", "automations: this automation is gone");
						return found;
					}, ctx);
					const trigger = row.settings.trigger;
					if (trigger.kind !== "webhook" || trigger.auth === "none")
						throw invalid("args", "automations: this automation takes no secret");
					const secret = randomBytes(24).toString("base64url");
					const secrets = await ctx.get(Secrets, {});
					const token = await secrets.put({ thing: asId as never, value: new TextEncoder().encode(secret) }, ctx);
					await store.keepSecret({ automation: asId, token, hint: secret.slice(0, 4) }, ctx);
					if (row.secret !== "")
						await secrets.remove({ thing: asId as never, token: row.secret }, ctx).catch(() => undefined);
					return { secret };
				},
				log: async ({ limit }, ctx) => ({
					runs: await store.runsFor({ automation: asId, limit }, ctx),
				}),
			};
		},
		making: async ({ thing, workspace, input, by }, ctx) => {
			const caller = callerOf(by);
			checkSettings(input.settings);
			const reaches = await canRun(workspace, input.settings, caller, ctx);
			const enabled = (input.enabled ?? false) && reaches;
			if (enabled) checkRunnable(input.settings.trigger);
			const agentMade = caller.kind !== "person";
			const recurring = input.settings.trigger.kind === "schedule" && input.settings.trigger.rule.kind !== "once";
			const expiresAt = agentMade && recurring ? ((Date.now() + 30 * 86_400_000) as EpochMs) : (0 as EpochMs);
			await (await ctx.get(AutomationStore, {})).create(
				{
					automation: thing as AutomationId,
					workspace,
					name: "",
					settings: input.settings,
					enabled,
					actsAs: caller,
					expiresAt,
				},
				ctx,
			);
		},
		made: async ({ thing }, ctx) => {
			const things = await ctx.get(Things, {});
			const name = (await things.nameOf({ thing }, ctx)) ?? "";
			await (await ctx.get(AutomationStore, {})).setName({ automation: thing as AutomationId, name }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(AutomationStore, {})).remove({ automation: thing as AutomationId }, ctx);
		},
	});
}

/** Serves the global pause switch. */
export function serveSwitches(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, SwitchesKind, {
		implement: ({ self }) => {
			const store = self.get(AutomationStore, {});
			return {
				paused: () => store.paused,
				pauseAll: ({ paused }, ctx) => store.setPaused({ paused }, ctx),
			};
		},
	});
	thingServer(host, PlaceSwitchesKind, {
		making: async ({ workspace, input }, ctx) => {
			await (await ctx.get(AutomationStore, {})).setPlacePaused({ workspace, paused: input.paused ?? false }, ctx);
		},
		implement: ({ workspace, self }) => {
			const store = self.get(AutomationStore, {});
			return {
				paused: () =>
					self.derive(
						[store.placePauses],
						([places]) => places.find((p) => p.workspace === workspace)?.paused ?? false,
					),
				pauseAll: ({ paused }, ctx) => store.setPlacePaused({ workspace, paused }, ctx),
			};
		},
	});
}

/** Serves the approval request type on a facet's self. */
export function serveRequests(self: Parameters<typeof serveRequestTypes>[0]): void {
	serveRequestTypes(self, [ToolApproval]);
}
