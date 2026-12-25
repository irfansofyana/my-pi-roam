// The automations plugin on a session's worker: its Code Mode tools (`automations__tools__*`), the destructive-action
// gate and read-only guard on automation runs, and run-end reports back to the server.

import {
	agentTool,
	arr,
	bool,
	type Context,
	type Ctx,
	contribute,
	defineFacet,
	described,
	type EpochMs,
	forbidden,
	int,
	invalid,
	nul,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	type RequestId,
	type SessionId,
	type Static,
	sessionOf,
	str,
	ThingsList,
	union,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { drawnInput, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	chord,
	defineExtension,
	type EntryId,
	GenerationTask,
	hook,
	LiveDoc,
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	ToolTask,
	WorkerRuntime,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import {
	againAll,
	againWhen,
	answered,
	type CodeModeTool,
	defineTool,
	getThingWith,
	HarnessPlugins,
	type HarnessTool,
	type HeldThing,
	makeAsAgents,
	managedPart,
	managedTools,
	type SessionObjects,
	thingHarness,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { computerZone } from "./clock.ts";
import {
	AUTOMATION_SWITCHES,
	AutomationId,
	AutomationKind,
	type AutomationToolsId,
	AutomationToolsKind,
	FIRST_LIMITS,
	Guardrail,
	Limits,
	PROMPT_MAX,
	RunEntry,
	type RunNote,
	RunRow,
	SettingsChange,
	type Target,
	ToolApproval,
	ToolPolicy,
	Trigger,
} from "./contract.ts";
import { destructiveOf, readsOnly, type SeenCall } from "./guardrail.ts";
import { AgentStanding, RunReports } from "./own.ts";
import { automationsPlugin } from "./plugin.ts";
import { nextTimes, ScheduleError, zoneOfTrigger } from "./schedule.ts";

type SessionHere = SessionObjects["here"];

type ToolsId = HeldThing<typeof AutomationToolsKind>["thing"];

const TOOL = {
	list: toolName("list"),
	read: toolName("read"),
	make: toolName("make"),
	change: toolName("change"),
	switch: toolName("switch"),
	run: toolName("run"),
	runs: toolName("runs"),
	times: toolName("times"),
} as const;

function toolName(verb: string): string {
	return agentTool(AutomationToolsKind.name, verb);
}

const SWITCH_OF: Readonly<Record<string, (typeof AUTOMATION_SWITCHES)[number]>> = {
	[TOOL.list]: "list",
	[TOOL.read]: "read",
	[TOOL.make]: "make",
	[TOOL.change]: "change",
	[TOOL.switch]: "switch",
	[TOOL.run]: "run",
	[TOOL.runs]: "runs",
	[TOOL.times]: "times",
};

const DESCRIPTION =
	"Automations: saved prompts on a schedule or webhook that start or wake a session; agents make scheduled ones here.";

const INSTRUCTIONS =
	'Use these when a person asks for something later or regularly ("remind me at 5", "every weekday at 9"). ' +
	"A run sends the saved prompt as a task to the target session; `make` defaults to waking this session and uses " +
	"`standard` tools (destructive actions ask first). Agents cannot create webhook triggers or full-access runs. " +
	"Check with `read` / `runs` after acting, and tell the person the next run time and zone.";

const TargetInput = obj({
	mode: opt(oneOf("new_session", "existing_session")),
	session: opt(str<SessionId>()),
	model: opt(union([ModelChoice, nul()])),
	tools: opt(ToolPolicy),
	guardrail: opt(Guardrail),
	title: opt(str({ max: 200 })),
	delivery: opt(oneOf("followUp", "steer")),
});
type TargetInput = Static<typeof TargetInput>;

const One = obj({ automation: AutomationId });

/** The automations tools, built per session objects. */
function automationTools(here: SessionHere): CodeModeTool[] {
	return [
		listTool(here),
		readTool(),
		makeTool(here),
		changeTool(),
		switchTool(),
		runTool(here),
		runsTool(here),
		timesTool(),
	];
}

async function standingOf(automation: AutomationId, ctx: Ctx<PiRoamPrincipal>): Promise<Static<typeof AgentStanding>> {
	const held = await getThingWith(AutomationKind, automation as never, "read", ctx);
	const settings = held.settings.value;
	const status = held.status.value;
	const enabled = held.enabled.value;
	let next: string[] = [];
	let timeZone = "";
	let problem = "";
	if (settings.trigger.kind === "schedule") {
		timeZone = zoneOfTrigger(settings.trigger, computerZone());
		try {
			next = nextTimes(settings.trigger.rule, Date.now(), 3, computerZone()).map((at) => new Date(at).toISOString());
			if (next.length === 0) problem = "no future run with this schedule";
		} catch (error) {
			if (error instanceof ScheduleError) problem = error.message;
			else throw error;
		}
	}
	return {
		automation,
		name: held.name.value,
		settings,
		enabled,
		status,
		next,
		timeZone,
		problem,
	};
}

function listTool(here: SessionHere): CodeModeTool {
	return defineTool({
		name: TOOL.list,
		description:
			"Lists the automations you can read here and above, with their settings, whether they are on, status and " +
			"next run times.",
		parameters: obj({}),
		structuredOutputSchema: obj({ automations: arr(AgentStanding) }),
		replay: "safe",
		scope: "main",
		execute: async (_args, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const listed = await ctx.get(ThingsList, {
						workspace: here.info.value.workspace,
						kind: AutomationKind.name,
						from: "",
					});
					const watched = await listed.list.watch(ctx);
					try {
						const ids = watched.value.rows
							.filter((row) => row.ticks.includes("read"))
							.map((row) => row.thing as unknown as AutomationId);
						return { automations: await Promise.all(ids.map((id) => standingOf(id, ctx))) };
					} finally {
						await watched.stop();
					}
				}, context),
			),
	});
}

function readTool(): CodeModeTool {
	return defineTool({
		name: TOOL.read,
		description:
			"Reads one automation's settings, on/off state, status and next run times (`automation` id from list or make).",
		parameters: One,
		structuredOutputSchema: AgentStanding,
		replay: "safe",
		scope: "main",
		execute: async ({ automation }, _api, context) =>
			answered(await chord((ctx) => standingOf(automation, ctx), context)),
	});
}

function makeTool(here: SessionHere): CodeModeTool {
	return defineTool({
		name: TOOL.make,
		description:
			"Makes a scheduled automation. Default target is this session; give `workspace` to live in a place instead. " +
			"Agents cannot make webhook triggers or `full` tool access. Answers the automation's standing.",
		parameters: obj({
			name: described(str({ min: 1, max: 200 }), "A short name people see."),
			prompt: described(str({ min: 1, max: PROMPT_MAX }), "The whole task each run receives."),
			trigger: described(Trigger, 'A schedule trigger (`kind: "schedule"`); webhook triggers are person-only.'),
			target: opt(described(TargetInput, "Optional target overrides.")),
			description: opt(described(str({ max: 2_000 }), "Optional description.")),
			limits: opt(described(Limits, "Optional limits.")),
			workspace: opt(
				described(str<WorkspaceId>(), "A place id from the workspace tools; omit to live in this session."),
			),
		}),
		structuredOutputSchema: AgentStanding,
		scope: "main",
		execute: async ({ name, prompt, trigger, target, description, limits, workspace }, _api, context) => {
			if (trigger.kind === "webhook")
				throw forbidden("automations: agents cannot make webhook triggers; a person can add one");
			const current = here.info.value.workspace;
			const inSession = here.info.value.kind === SessionWorkspace.name && workspace === undefined;
			const session = inSession ? (sessionOf(current) as SessionId) : ("" as SessionId);
			const given: TargetInput = target ?? {};
			const tools: Target extends { tools: infer T } ? T : never = given.tools ?? "standard";
			if (tools === "full")
				throw forbidden("automations: agents cannot make full-access automations; a person can raise it");
			const mode = given.mode ?? (inSession ? "existing_session" : "new_session");
			const targetSession = given.session ?? session;
			if (mode === "existing_session" && targetSession === "")
				throw invalid("args", "automations: an existing-session automation needs a session id");
			const built: Static<typeof Target> = {
				mode,
				session: targetSession,
				model: given.model ?? null,
				tools,
				guardrail: given.guardrail ?? "ask",
				title: given.title ?? "",
				delivery: given.delivery ?? "followUp",
			};
			const settings = {
				description: description ?? "",
				trigger: trigger.kind === "schedule" ? trigger : trigger,
				prompt,
				target: built,
				limits: limits ?? FIRST_LIMITS,
			};
			const id = await chord(
				async (ctx) => await makeAsAgents(here, workspace, AutomationKind, { name, input: { settings } }, ctx),
				context,
			);
			return answered(await chord((ctx) => standingOf(id as unknown as AutomationId, ctx), context));
		},
	});
}

function changeTool(): CodeModeTool {
	return defineTool({
		name: TOOL.change,
		description:
			"Changes an automation you may edit: only fields given in `change`. Agents cannot make it a webhook or raise " +
			"it to `full` tools. Answers the standing.",
		parameters: obj({
			automation: AutomationId,
			change: described(SettingsChange, "Fields to change; omitted fields stay."),
		}),
		structuredOutputSchema: AgentStanding,
		scope: "main",
		execute: async ({ automation, change }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					if (change.trigger?.kind === "webhook")
						throw forbidden("automations: agents cannot make webhook triggers");
					if (change.target?.tools === "full")
						throw forbidden("automations: agents cannot raise an automation to full access");
					const held = await getThingWith(AutomationKind, automation as never, "edit", ctx);
					await held.change(change, ctx);
					return await standingOf(automation, ctx);
				}, context),
			),
	});
}

function switchTool(): CodeModeTool {
	return defineTool({
		name: TOOL.switch,
		description: "Switches an automation you may edit on or off. Answers the standing.",
		parameters: obj({ automation: AutomationId, on: bool() }),
		structuredOutputSchema: AgentStanding,
		scope: "main",
		execute: async ({ automation, on }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const held = await getThingWith(AutomationKind, automation as never, "edit", ctx);
					await held.switchOn({ on }, ctx);
					return await standingOf(automation, ctx);
				}, context),
			),
	});
}

function runTool(_here: unknown): CodeModeTool {
	return defineTool({
		name: TOOL.run,
		description:
			"Runs an automation you may edit once now, past schedule and limits. A webhook automation runs with a sample " +
			"event. Answers the new run.",
		parameters: obj({
			automation: AutomationId,
			payload: opt(described(str({ max: 200_000 }), "Optional JSON test payload.")),
		}),
		structuredOutputSchema: RunRow,
		scope: "main",
		execute: async ({ automation, payload }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const held = await getThingWith(AutomationKind, automation as never, "edit", ctx);
					return await held.runNow({ ...(payload === undefined ? {} : { payload }) }, ctx);
				}, context),
			),
	});
}

function runsTool(here: SessionHere): CodeModeTool {
	return defineTool({
		name: TOOL.runs,
		description: "Lists the newest runs of one automation, or of every automation you can read here and above.",
		parameters: obj({
			automation: opt(AutomationId),
			limit: opt(described(int({ min: 1, max: 100 }), "Most runs (20).")),
		}),
		structuredOutputSchema: obj({ runs: arr(RunRow) }),
		replay: "safe",
		scope: "main",
		execute: async ({ automation, limit = 20 }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const ids: AutomationId[] =
						automation === undefined
							? await (async () => {
									const listed = await ctx.get(ThingsList, {
										workspace: here.info.value.workspace,
										kind: AutomationKind.name,
										from: "",
									});
									const watched = await listed.list.watch(ctx);
									try {
										return watched.value.rows
											.filter((row) => row.ticks.includes("read"))
											.map((row) => row.thing as unknown as AutomationId);
									} finally {
										await watched.stop();
									}
								})()
							: [automation];
					const chunks: (readonly RunRow[])[] = [];
					for (const id of ids) {
						const held = await getThingWith(AutomationKind, id as never, "read", ctx);
						const { runs } = await held.log({ limit }, ctx);
						chunks.push(runs);
					}
					return {
						runs: chunks
							.flat()
							.sort((a, b) => b.at - a.at)
							.slice(0, limit),
					};
				}, context),
			),
	});
}

function timesTool(): CodeModeTool {
	return defineTool({
		name: TOOL.times,
		description: "Previews the next times of a schedule trigger, or of a scheduled automation you can read.",
		parameters: obj({
			trigger: opt(Trigger),
			automation: opt(AutomationId),
			count: opt(described(int({ min: 1, max: 20 }), "How many times (5).")),
		}),
		structuredOutputSchema: obj({ next: arr(str()), timeZone: str(), problem: str() }),
		replay: "safe",
		scope: "main",
		execute: async ({ trigger, automation, count = 5 }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const found =
						trigger ??
						(automation === undefined
							? undefined
							: (await getThingWith(AutomationKind, automation as never, "read", ctx)).settings.value.trigger);
					if (found?.kind !== "schedule")
						return { next: [], timeZone: "", problem: "give a schedule `trigger` or a scheduled `automation`" };
					try {
						const timeZone = zoneOfTrigger(found, computerZone());
						const next = nextTimes(found.rule, Date.now(), count, computerZone()).map((at) =>
							new Date(at).toISOString(),
						);
						return { next, timeZone, problem: next.length === 0 ? "no future run" : "" };
					} catch (error) {
						if (error instanceof ScheduleError) return { next: [], timeZone: "", problem: error.message };
						throw error;
					}
				}, context),
			),
	});
}

/** Wraps a tool with its switch and effect check. */
function guarded(
	tool: CodeModeTool,
	held: HeldThing<typeof AutomationToolsKind>,
	inEffect: (thing: ToolsId) => boolean,
): HarnessTool {
	const sw = SWITCH_OF[tool.name];
	return {
		...tool,
		execute: async (args, api, context) => {
			if (held.ref.state.value.kind === "loading") await settled(held.ref.state, context);
			if (!inEffect(held.thing)) throw forbidden(`${tool.name} comes from automation tools no longer in effect`);
			const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
			if (use === undefined) throw forbidden(`${tool.name} is no longer given here`);
			if (sw !== undefined && use.disabled.value.includes(sw)) throw forbidden(`${tool.name} is switched off here`);
			return tool.execute(args, api, context);
		},
	} as HarnessTool;
}

async function settled(state: HeldThing<typeof AutomationToolsKind>["ref"]["state"], context: Context) {
	try {
		await until(state, (now) => now.kind !== "loading", context);
	} catch {
		context.abortSignal?.throwIfAborted();
	}
}

// ---- Guardrail and reports -------------------------------------------------

/** What the gate remembers for one parked call. */
type Asked = { readonly request: RequestId; readonly signature: string };
const ASKED = automationsPlugin.id("asked");
const APPROVAL_WHY = "The automation wants to run a destructive action.";

/** The run note of the current run, or undefined for a person-started turn. */
async function currentNote(
	api: {
		readonly conversationId: string;
		readonly taskId?: string;
		entries?: unknown;
		snapshot?: unknown;
	},
	context: Context,
): Promise<RunNote | undefined> {
	const typed = api as unknown as {
		readonly conversationId: string;
		snapshot: (
			doc: unknown,
			conversation: string,
			context: Context,
		) => Promise<{ run?: { first?: EntryId } } | undefined>;
		entries: (
			query: { order: "descending"; minEntryId?: EntryId },
			limit: number,
			cursor: undefined,
			context: Context,
		) => Promise<{ items: readonly { kind: string; data?: unknown; drawn?: unknown }[] }>;
	};
	const snap = await typed.snapshot(LiveDoc, typed.conversationId, context);
	const first = snap?.run?.first;
	const query = { order: "descending" as const, ...(first === undefined ? {} : { minEntryId: first }) };
	const { items } = await typed.entries(query, 200, undefined, context);
	for (const entry of items) {
		if (entry.kind !== RunEntry.kind) continue;
		const note = drawnInput(entry as never)?.data as RunNote | undefined;
		if (note !== undefined) return note;
	}
	return undefined;
}

function signatureOf(call: SeenCall): string {
	try {
		return `${call.name}:${JSON.stringify(call.arguments ?? {})}`;
	} catch {
		return call.name;
	}
}

/** The destructive-action/read-only gate installed on every conversation. */
const GUARD = defineExtension({
	name: automationsPlugin.id("guard"),
	hooks: [
		hook(ToolTask, {
			beforeTool: async (call, api, context) => {
				const note = await currentNote(api as never, context);
				if (note === undefined) return undefined;
				if (note.tools === "full") return undefined;
				if (note.tools === "read") {
					if (readsOnly(call.name)) return undefined;
					return {
						block: "This automation run may only read: its policy is `read`. Say what you would do instead; a person can raise the policy.",
					};
				}
				const risk = destructiveOf(call as SeenCall);
				if (risk === null) return undefined;
				if (note.guardrail === "deny")
					return { block: `Destructive action blocked by this automation's guardrail (${risk.why}).` };
				const asked = await api.memo<Asked>(ASKED, context);
				const signature = signatureOf(call as SeenCall);
				if (asked !== undefined && asked.signature !== signature)
					return { block: "The tool call changed after approval was requested." };
				const settledAnswer =
					asked === undefined ? undefined : await api.readSignal(RequestSettled, asked.request, context);
				if (settledAnswer?.kind === "value")
					return allowed(settledAnswer.value) ? undefined : { block: refusal(settledAnswer.value) };
				if (asked !== undefined) return { sleep: { signals: [RequestSettled.key(asked.request)] } };
				const gated = { conversationId: api.conversationId, callId: call.id, taskId: api.taskId };
				let receipt: Awaited<ReturnType<typeof raiseAsAgents>>;
				try {
					receipt = await raiseAsAgents(
						ToolApproval,
						{
							input: {
								automation: note.automation,
								run: note.run,
								tool: call.name,
								summary: risk.summary,
							},
							why: APPROVAL_WHY,
						},
						withRequestInvocation(gated, context),
					);
				} catch {
					return { block: "A person could not be asked to approve this destructive action." };
				}
				if (receipt.status !== "open" && receipt.status !== "resolved")
					return { block: refusal({ status: receipt.status, result: undefined } as never) };
				await api.memo<Asked>(ASKED, { request: receipt.request, signature }, context);
				return { sleep: { signals: [RequestSettled.key(receipt.request)] } };
			},
		}),
	],
});

function allowed(value: RequestSettledValue): boolean {
	if (value.status !== "resolved") return false;
	const result = value.result;
	return typeof result === "object" && result !== null && "allow" in result && result.allow === true;
}

function refusal(value: Pick<RequestSettledValue, "status">): string {
	if (value.status === "expired") return "Nobody approved this destructive action in time.";
	if (value.status === "closed") return "The approval request was closed.";
	return "A person declined this destructive action.";
}

/** What a run's report carries; read from the finished turn's entries. */
type RunMessage = { readonly automation: AutomationId; readonly run: string };

async function runsIn(
	api: {
		entries(
			query: { minEntryId: EntryId; maxEntryId: EntryId; order: "ascending" },
			limit: number,
			cursor: unknown,
			context: Context,
		): Promise<{
			readonly items: readonly { kind: string; data?: unknown; drawn?: unknown }[];
			readonly next?: unknown;
		}>;
	},
	{ first, last }: { readonly first: EntryId; readonly last: EntryId },
	context: Context,
): Promise<RunMessage[]> {
	const out: RunMessage[] = [];
	const query = { minEntryId: first, maxEntryId: last, order: "ascending" as const };
	for (let cursor: unknown; ; ) {
		const { items, next } = await api.entries(query, 200, cursor, context);
		for (const entry of items) {
			if (entry.kind !== RunEntry.kind) continue;
			const note = drawnInput(entry as never)?.data as RunNote | undefined;
			if (note !== undefined) out.push({ automation: note.automation, run: note.run });
		}
		if (next === undefined) return out;
		cursor = next;
	}
}

function textOf(entry: unknown): string {
	const message = (
		entry as { model?: readonly { role?: string; content?: readonly { type?: string; text?: string }[] }[] }
	)?.model?.[0];
	if (message?.role !== "assistant") return "";
	return (message.content ?? []).map((part) => (part?.type === "text" ? (part.text ?? "") : "")).join("\n");
}

function firstLine(text: string): string {
	const line = text.split(/\r?\n/).find((each) => each.trim() !== "") ?? "";
	return line.trim().slice(0, 250);
}

const ToolSwitch = oneOf(...AUTOMATION_SWITCHES, "manage");

/** Own tool: reads a tools thing's switches off. */
function configOwnTool(): CodeModeTool {
	return defineTool({
		name: "config",
		description:
			"Reads which automation tools are switched off on an automation tools thing (`thing` from workspace things).",
		parameters: obj({ thing: str<AutomationToolsId>() }),
		structuredOutputSchema: obj({ disabled: arr(ToolSwitch) }),
		replay: "safe",
		scope: "main",
		execute: async ({ thing }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const held = await getThingWith(AutomationToolsKind, thing, "read", ctx);
					return { disabled: [...held.disabled.value] };
				}, context),
			),
	});
}

/** Own tool: switches one automation tool on or off on a thing the caller may edit. */
function switchOwnTool(): CodeModeTool {
	return defineTool({
		name: "switch-tool",
		description:
			"Switches one automation tool on or off in an automation tools thing you may edit; answers the switches off.",
		parameters: obj({ thing: str<AutomationToolsId>(), tool: ToolSwitch, on: bool() }),
		structuredOutputSchema: obj({ disabled: arr(ToolSwitch) }),
		scope: "main",
		execute: async ({ thing, tool, on }, _api, context) =>
			answered({
				disabled: await chord(
					async (ctx) => [
						...(await (
							await getThingWith(AutomationToolsKind, thing, "edit", ctx)
						).switchTool({ tool, on }, ctx)),
					],
					context,
				),
			}),
	});
}

export default defineFacet((host, self) => {
	// The tools switches kind's own config/switch tools and its switchable automation tools.
	thingTools(self, AutomationToolsKind, {
		description: DESCRIPTION,
		instructions: INSTRUCTIONS,
		tools: (objects) => managedTools(objects.here, AutomationToolsKind, [configOwnTool(), switchOwnTool()]),
	});
	let nearestNow: ToolsId | undefined;
	const inEffect = (thing: ToolsId) => thing === nearestNow;
	thingHarness(self, AutomationToolsKind, (things, objects) => {
		const nearest = things.at(-1);
		nearestNow = nearest?.thing;
		const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
		if (nearest === undefined || use === undefined) return {};
		const disabled: readonly string[] = use.disabled.value;
		const tools = automationTools(objects.here).filter((tool) => {
			const sw = SWITCH_OF[tool.name];
			return sw === undefined || !disabled.includes(sw);
		});
		return {
			tools: tools.map((tool) => guarded(tool, nearest, inEffect)),
			...managedPart(disabled),
			again: againAll(
				againWhen([use.disabled], (off) => AUTOMATION_SWITCHES.filter((name) => off.includes(name)).join(",")),
			),
		};
	});

	// Guardrail and run reports, installed in every conversation.
	contribute(host, automationsPlugin.id("worker-hooks"), (part) => {
		const server = part.get(RunReports, { session: part.registry(WorkerRuntime).value.session });
		part.contribute(HarnessPlugins, [
			GUARD,
			defineExtension({
				name: automationsPlugin.id("reports"),
				hooks: [
					hook(GenerationTask, {
						afterRun: async (end, api, context) => {
							const runs = await runsIn(api as never, end as never, context).catch(() => []);
							if (runs.length === 0) return undefined;
							const line = firstLine(textOf(await api.entry(end.answer, context).catch(() => undefined)));
							const said = {
								status: "done" as const,
								reason: "",
								error: "",
								summary: line,
								endedAt: Date.now() as EpochMs,
							};
							for (const run of runs) await server.ended({ ...run, said }, context).catch(() => undefined);
							return undefined;
						},
						onRunEnd: async (end, api, context) => {
							if (end.kind === "answered" || end.first === undefined || end.last === undefined) return;
							const runs = await runsIn(api as never, { first: end.first, last: end.last }, context).catch(
								() => [],
							);
							if (runs.length === 0) return;
							const stopped = end.reason === "aborted" || end.reason === "reset";
							const said = {
								status: stopped ? ("stopped" as const) : ("failed" as const),
								reason: String(end.reason ?? "").slice(0, 100),
								error: stopped || typeof end.detail !== "string" ? "" : end.detail.slice(0, 500),
								summary: "",
								endedAt: Date.now() as EpochMs,
							};
							for (const run of runs) await server.ended({ ...run, said }, context).catch(() => undefined);
							return undefined;
						},
					}),
				],
			}),
		]);
	});
});
