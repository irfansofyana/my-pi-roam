// The automations plugin's kinds and shared shapes: the automation kind (`automations.automation`), the pause
// switches (`automations.switches` and `automations.place-switches`), the agent tools kind (`automations.tools`),
// the run entry kind and the requests/responses its facets share. Data only: every facet imports it.

import {
	admin,
	arr,
	type Brand,
	bool,
	Caller,
	EpochMs,
	editor,
	type IdOf,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	Server,
	type SessionId,
	type Static,
	str,
	union,
	unknown,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import { automationsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** One automation's own view. */
export const AutomationView = automationsPlugin.view("automation");

/** The automations page view. */
export const AutomationsView = automationsPlugin.view("page");

/** The listed Automations app. */
export const AutomationsApp = automationsPlugin.app("app");

/** Every session the reader is in, the last used first: what an automation can wake. */
export const WakeableSessions = automationsPlugin.selection("sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** The longest prompt, in characters. */
export const PROMPT_MAX = 50_000;

/** The tool policy of an automation's runs. */
export const TOOL_POLICIES = ["read", "standard", "full"] as const;
/** A tool policy (one of `TOOL_POLICIES`). */
export type ToolPolicy = (typeof TOOL_POLICIES)[number];
export const ToolPolicy = oneOf(...TOOL_POLICIES);

/** How a `standard` run handles a destructive call. */
export const GUARDRAILS = ["ask", "deny"] as const;
/** A guardrail (one of `GUARDRAILS`). */
export type Guardrail = (typeof GUARDRAILS)[number];
export const Guardrail = oneOf(...GUARDRAILS);

/** How a webhook proves it is genuine (`none`: loopback only). */
export const WEBHOOK_AUTHS = ["token", "hmac-sha256", "standard-webhooks", "none"] as const;
/** A webhook auth mode (one of `WEBHOOK_AUTHS`). */
export type WebhookAuth = (typeof WEBHOOK_AUTHS)[number];
export const WebhookAuth = oneOf(...WEBHOOK_AUTHS);

/** A local time of day, HH:MM. */
export const TimeOfDay = str({ pattern: "^(?:[01]\\d|2[0-3]):[0-5]\\d$" });

/** An IANA time zone name. */
export const TimeZone = str({ min: 1, max: 100 });

/** An ISO timestamp with an offset (or Z). */
export const TimeText = str({ min: 1, max: 48 });

/** A weekday, 0 = Sunday … 6 = Saturday. */
export const Weekday = int({ min: 0, max: 6 });

/** When a schedule runs. */
export const ScheduleRule = union([
	obj({ kind: lit("once"), at: TimeText }),
	obj({ kind: lit("interval"), minutes: int({ min: 5, max: 525_600 }) }),
	obj({ kind: lit("fixed"), time: TimeOfDay, days: arr(Weekday, { max: 7 }), timeZone: TimeZone }),
	obj({ kind: lit("cron"), expression: str({ min: 5, max: 200 }), timeZone: TimeZone }),
]);
/** When a schedule runs (see `ScheduleRule`). */
export type ScheduleRule = Static<typeof ScheduleRule>;

/** One webhook filter: a dotted path in the event equals a value, or is one of a list. */
export const WebhookFilter = obj({
	path: str({ min: 1, max: 200 }),
	equals: opt(str({ max: 2_000 })),
	in: opt(arr(str({ max: 2_000 }), { max: 100 })),
});
/** One webhook filter (see `WebhookFilter`). */
export type WebhookFilter = Static<typeof WebhookFilter>;

/** What starts an automation. */
export const Trigger = union([
	obj({ kind: lit("schedule"), rule: ScheduleRule }),
	obj({
		kind: lit("webhook"),
		auth: WebhookAuth,
		filters: arr(WebhookFilter, { max: 20 }),
		dedupeKey: opt(str({ max: 200 })),
		coalesceKey: opt(str({ max: 200 })),
		coalesceSeconds: opt(int({ min: 10, max: 3_600 })),
	}),
]);
/** What starts an automation (see `Trigger`). */
export type Trigger = Static<typeof Trigger>;

/** Where a run goes and what it may do. */
export const Target = obj({
	mode: oneOf("new_session", "existing_session"),
	session: str<SessionId>(),
	model: union([ModelChoice, nul()]),
	tools: ToolPolicy,
	guardrail: Guardrail,
	title: str({ max: 200 }),
	delivery: oneOf("followUp", "steer"),
});
/** Where a run goes (see `Target`). */
export type Target = Static<typeof Target>;

/** Limits and safety valves. */
export const Limits = obj({
	catchUpHours: int({ min: 0, max: 168 }),
	perHour: int({ min: 1, max: 600 }),
});
/** Limits (see `Limits`). */
export type Limits = Static<typeof Limits>;

/** An automation's settings. */
export const Settings = obj({
	description: str({ max: 2_000 }),
	trigger: Trigger,
	prompt: str({ min: 1, max: PROMPT_MAX }),
	target: Target,
	limits: Limits,
});
/** Settings (see `Settings`). */
export type Settings = Static<typeof Settings>;

/** Settings as a change request: each field given replaces its own. */
export const SettingsChange = obj({
	description: opt(str({ max: 2_000 })),
	trigger: opt(Trigger),
	prompt: opt(str({ min: 1, max: PROMPT_MAX })),
	target: opt(Target),
	limits: opt(Limits),
});
/** A settings change (see `SettingsChange`). */
export type SettingsChange = Static<typeof SettingsChange>;

/** Defaults for a new automation. */
export const FIRST_LIMITS: Limits = { catchUpHours: 6, perHour: 12 };

/** Default target: a new session, standard tools with a destructive-action gate, queued delivery. */
export const DEFAULT_TARGET: Target = {
	mode: "new_session",
	session: "" as SessionId,
	model: null,
	tools: "standard",
	guardrail: "ask",
	title: "",
	delivery: "followUp",
};

/** The default schedule: daily at 09:00 in a given zone. */
export function defaultTrigger(timeZone: string): Trigger {
	return {
		kind: "schedule",
		rule: { kind: "fixed", time: "09:00", days: [], timeZone },
	};
}

/** An automation's id. */
export type AutomationId = Brand<string, "automations.automation">;

/** An automation's id's schema. */
export const AutomationId = str<AutomationId>();

/** Why an automation is off (`""`: it is on or individually paused). */
export const OFF_REASONS = ["", "approval", "failures", "finished", "expired"] as const;
/** Why an automation is off (one of `OFF_REASONS`). */
export type OffReason = (typeof OFF_REASONS)[number];
export const OffReason = oneOf(...OFF_REASONS);

/** What started a run. */
export const RUN_SOURCES = ["schedule", "webhook", "manual"] as const;
/** A run source (one of `RUN_SOURCES`). */
export type RunSource = (typeof RUN_SOURCES)[number];
export const RunSource = oneOf(...RUN_SOURCES);

/** How a run stands. */
export const RUN_STATUSES = [
	"pending",
	"running",
	"waiting_for_approval",
	"done",
	"failed",
	"stopped",
	"skipped",
] as const;
/** A run status (one of `RUN_STATUSES`). */
export type RunStatus = (typeof RUN_STATUSES)[number];
export const RunStatus = oneOf(...RUN_STATUSES);

/** An automation's newest run, for lists. */
export const LastRun = obj({
	run: str(),
	at: EpochMs,
	status: RunStatus,
	reason: str(),
	session: str<SessionId>(),
});
/** An automation's newest run (see `LastRun`). */
export type LastRun = Static<typeof LastRun>;

/** How an automation stands now. */
export const Status = obj({
	nextAt: EpochMs,
	failures: int({ min: 0 }),
	off: OffReason,
	actsAs: Caller,
	hookPath: str(),
	secretHint: str(),
	session: str<SessionId>(),
	paused: bool(),
	expiresAt: EpochMs,
});
/** How an automation stands (see `Status`). */
export type Status = Static<typeof Status>;

/** One run, as the log and UI show it. */
export const RunRow = obj({
	automation: AutomationId,
	run: str(),
	at: EpochMs,
	startedAt: EpochMs,
	dueAt: EpochMs,
	source: RunSource,
	status: RunStatus,
	reason: str(),
	error: str(),
	summary: str(),
	session: str<SessionId>(),
	manual: bool(),
	endedAt: EpochMs,
});
/** One run (see `RunRow`). */
export type RunRow = Static<typeof RunRow>;

/** What a session's worker reports when a run's agent work ends. */
export const SaidRun = obj({
	status: oneOf("done", "failed", "stopped"),
	reason: str({ max: 100 }),
	error: str({ max: 500 }),
	summary: str({ max: 300 }),
	endedAt: EpochMs,
});
/** A run end report (see `SaidRun`). */
export type SaidRun = Static<typeof SaidRun>;

/** What a run's message in a transcript carries (the worker gate reads `tools`/`guardrail`; the note draws the rest). */
export type RunNote = {
	readonly automation: AutomationId;
	readonly name: string;
	readonly run: string;
	readonly source: RunSource;
	readonly tools: ToolPolicy;
	readonly guardrail: Guardrail;
	readonly test: boolean;
};

/** A run's note in a transcript. */
export const RunEntry = automationsPlugin.entry<RunNote>("run");

/** A preview of what a run would send and its next times. */
export const Preview = obj({
	prompt: str(),
	title: str(),
	next: arr(str()),
	timeZone: str(),
	problem: str(),
});
/** A preview (see `Preview`). */
export type Preview = Static<typeof Preview>;

/** The tool switches the automations tools kind gives, in Settings' order. */
export const AUTOMATION_SWITCHES = ["list", "read", "make", "change", "switch", "run", "runs", "times"] as const;
/** One automation tool switch. */
export type AutomationSwitch = (typeof AUTOMATION_SWITCHES)[number];

/** The automation tools kind: one switch per agent tool. */
export const AutomationToolsKind = automationsPlugin.thing("tools", toolSwitches(AUTOMATION_SWITCHES, "Automation"));

/** An automation tools thing's id. */
export type AutomationToolsId = IdOf<typeof AutomationToolsKind>;

/** The automation kind: settings, enabled state, status and methods. */
export const AutomationKind = automationsPlugin.thing("automation", {
	version: 1,
	make: { atLeast: editor },
	input: obj({ settings: Settings, enabled: opt(bool()) }),
	state: {
		settings: Settings,
		enabled: bool(),
		status: Status,
	},
	methods: {
		/** Applies `change`; the caller becomes who runs act as. */
		change: method(SettingsChange),
		/** Switches the automation on or off. */
		switchOn: method(obj({ on: bool() })),
		/** Starts one manual run now, past limits and schedule. */
		runNow: method(obj({ payload: opt(unknown()) }), RunRow),
		/** Previews the exact text and next times, without making anything. */
		preview: method(obj({ change: opt(SettingsChange), payload: opt(unknown()) }), Preview),
		/** Makes a fresh webhook secret and answers it once. */
		newSecret: method(obj({}), obj({ secret: str() })),
		/** Its newest runs, newest first. */
		log: method(obj({ limit: int({ min: 1, max: 100 }) }), obj({ runs: arr(RunRow) })),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["settings", "enabled", "status", "preview", "log"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "change", "switchOn", "runNow"],
			atLeast: editor,
		},
		secret: {
			label: messages.message("tickSecret"),
			for: "people",
			gives: ["read", "newSecret"],
			atLeast: editor,
		},
	},
});

/** The one global pause switch, seeded at Pi. */
export const SwitchesKind = automationsPlugin.thing("pause", {
	version: 1,
	state: { paused: bool() },
	methods: {
		pauseAll: method(obj({ paused: bool() })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["paused"], atLeast: viewer },
		pause: { label: messages.message("tickPause"), for: "people", gives: ["read", "pauseAll"], atLeast: admin },
	},
	seed: { name: "Automations", input: {} },
});

/** A per-place pause switch: Admin of the place makes or edits it. */
export const PlaceSwitchesKind = automationsPlugin.thing("place-switches", {
	version: 1,
	make: { atLeast: admin },
	state: { paused: bool() },
	input: obj({ paused: opt(bool()) }),
	methods: {
		pauseAll: method(obj({ paused: bool() })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["paused"], atLeast: viewer },
		pause: { label: messages.message("tickPause"), for: "people", gives: ["read", "pauseAll"], atLeast: admin },
	},
});

/** A request for a person to approve a destructive tool call a `standard` run attempted. */
export const ToolApproval = automationsPlugin.request("approval", {
	version: 1,
	input: obj({
		automation: AutomationId,
		run: str(),
		tool: str({ max: 200 }),
		summary: str({ max: 2_000 }),
	}),
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("approvalTitle"),
	describe: ({ tool, summary }) => `${tool}: ${summary}`,
	waiting: "Waiting for a person to approve a destructive action",
});

/** One automation in the page list. */
export const ListedAutomation = obj({
	automation: AutomationId,
	workspace: WorkspaceId,
	name: str(),
	enabled: bool(),
	off: OffReason,
	triggerKind: oneOf("schedule", "webhook"),
	triggerSummary: str(),
	nextAt: EpochMs,
	tools: ToolPolicy,
	targetMode: oneOf("new_session", "existing_session"),
	mayEdit: bool(),
	last: union([LastRun, nul()]),
	paused: bool(),
	placePaused: bool(),
	expiresAt: EpochMs,
});
/** One listed automation (see `ListedAutomation`). */
export type ListedAutomation = Static<typeof ListedAutomation>;

/** Every automation a reader may see, live, with its recent runs and pause state. */
export const MyAutomations = automationsPlugin.remote("mine", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		list: arr(ListedAutomation),
		runs: arr(RunRow),
		paused: bool(),
	},
	methods: {
		/** The next times of a trigger, in its own zone, for the form's preview. */
		times: method(
			obj({ trigger: Trigger, count: int({ min: 1, max: 20 }) }),
			obj({ times: arr(str()), timeZone: str(), problem: str() }),
		),
	},
});

/** A per-place pause state as the server's list shows it. */
export const PlacePauseRow = obj({ workspace: WorkspaceId, paused: bool() });
/** A per-place pause row (see `PlacePauseRow`). */
export type PlacePauseRow = Static<typeof PlacePauseRow>;
