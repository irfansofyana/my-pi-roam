// What the automations plugin's own facets share and nobody else uses: the stored automation shape, the pending
// delivery shape, the run report remote and the note schema a run's entry carries.

import {
	arr,
	bool,
	Caller,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	AutomationId,
	Guardrail,
	LastRun,
	OffReason,
	RunRow,
	RunSource,
	SaidRun,
	Settings,
	Status,
	ToolPolicy,
} from "./contract.ts";
import { automationsPlugin } from "./plugin.ts";

/** The path webhook calls are sent to, before the automation's id. */
export const HOOK_BASE = automationsPlugin.route("hook");

/** A model choice, or none. */
export const ModelOrNull = union([ModelChoice, nul()]);

/** A run's note in a transcript. */
export const RunNoteSchema = obj({
	automation: AutomationId,
	name: str(),
	run: str(),
	source: RunSource,
	tools: ToolPolicy,
	guardrail: Guardrail,
	test: bool(),
});

/** One automation as the store keeps it. */
export const StoredAutomation = obj({
	automation: AutomationId,
	workspace: WorkspaceId,
	name: str(),
	settings: Settings,
	sourceKind: oneOf("schedule", "webhook"),
	enabled: bool(),
	off: OffReason,
	failures: int({ min: 0 }),
	nextAt: EpochMs,
	actsAs: Caller,
	secret: str(),
	secretHint: str(),
	session: str<SessionId>(),
	sessionModel: ModelOrNull,
	last: union([LastRun, nul()]),
	expiresAt: EpochMs,
});
/** A stored automation (see `StoredAutomation`). */
export type StoredAutomation = Static<typeof StoredAutomation>;

/** A run's message waiting for delivery. */
export const PendingMessage = obj({
	automation: AutomationId,
	run: str(),
	text: str(),
	title: str(),
	note: RunNoteSchema,
	making: EpochMs,
});
/** A pending message (see `PendingMessage`). */
export type PendingMessage = Static<typeof PendingMessage>;

/** What the store's `start` methods answer: started, or why not. */
export const StartAnswer = union([
	obj({ kind: oneOf("started", "skipped", "rejected"), run: RunRow }),
	obj({ kind: oneOf("duplicate", "paused", "off", "rate", "gone", "filtered"), run: nul() }),
]);
/** A start answer (see `StartAnswer`). */
export type StartAnswer = Static<typeof StartAnswer>;

/** What a session's worker tells the server when a run's agent work ends. */
export const RunReports = automationsPlugin.remote("reports", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		ended: method(obj({ automation: AutomationId, run: str(), said: SaidRun })),
	},
});

/** Every automation row in one live list (server code). */
export const StoreRows = arr(StoredAutomation);
/** Every run row in one live list (server code). */
export const StoreRuns = arr(RunRow);

/** An automation as the agent tools report it: settings, how it stands and its next times. */
export const AgentStanding = obj({
	automation: AutomationId,
	name: str(),
	settings: Settings,
	enabled: bool(),
	status: Status,
	next: arr(str()),
	timeZone: str(),
	problem: str(),
});
/** An agent standing (see `AgentStanding`). */
export type AgentStanding = Static<typeof AgentStanding>;
