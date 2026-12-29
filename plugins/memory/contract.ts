// The memory plugin's kinds (`memory.memory`, `memory.tools`): one store per place holding curated entries and the
// drafts waiting for review, and the agent tools kind switching the agents' tools and their approval mode. Data
// only: every facet imports it.

import {
	admin,
	arr,
	bool,
	EpochMs,
	editor,
	type IdOf,
	int,
	method,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { AgentTools, MANAGE } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { memoryPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** Where a memory entry shows in the prompt: agent notes or the person's profile. */
export const MEMORY_TARGETS = ["memory", "user"] as const;

/** A memory target (one of `MEMORY_TARGETS`). */
export const MemoryTarget = oneOf(...MEMORY_TARGETS);

/** A memory target (see `MemoryTarget`). */
export type MemoryTarget = Static<typeof MemoryTarget>;

/** What a memory entry is. */
export const MEMORY_TYPES = ["fact", "preference", "convention", "lesson", "correction"] as const;

/** A memory entry's type (one of `MEMORY_TYPES`). */
export const MemoryType = oneOf(...MEMORY_TYPES);

/** A memory entry's type (see `MemoryType`). */
export type MemoryType = Static<typeof MemoryType>;

/** The most characters one memory entry may hold. */
export const MEMORY_TEXT_MAX = 2_000;

/** One memory entry's text: 1 to `MEMORY_TEXT_MAX` characters. */
export const MemoryText = str({ min: 1, max: MEMORY_TEXT_MAX });

/** An entry's id. */
export const MemoryEntryId = str({ min: 1, max: 64 });

/** One saved memory entry. */
export const MemoryEntry = obj({
	id: MemoryEntryId,
	target: MemoryTarget,
	type: MemoryType,
	text: MemoryText,
	createdAt: EpochMs,
});

/** One saved memory entry (see `MemoryEntry`). */
export type MemoryEntry = Static<typeof MemoryEntry>;

/**
 * What `stage` and `add` take: a new entry; `target` defaults to `memory`, `type` to `fact`. `again` saves one a person
 * rejected before.
 */
export const MemoryAdd = obj({
	target: opt(MemoryTarget),
	type: opt(MemoryType),
	text: MemoryText,
	again: opt(bool()),
});

/** What `stage` and `add` take (see `MemoryAdd`). */
export type MemoryAdd = Static<typeof MemoryAdd>;

/** What `patch` takes. */
export const MemoryPatch = obj({ entry: MemoryEntryId, text: MemoryText });

/** What `patch` takes (see `MemoryPatch`). */
export type MemoryPatch = Static<typeof MemoryPatch>;

/** Identifies one entry of a store. */
export const MemoryRef = obj({ entry: MemoryEntryId });

/** Identifies one entry of a store (see `MemoryRef`). */
export type MemoryRef = Static<typeof MemoryRef>;

/** The longest reason a person gives with a rejection. */
export const REASON_MAX = 300;

/** Why a person rejected a draft, in their words. */
export const MemoryReason = str({ min: 1, max: REASON_MAX });

/** What `reject` takes: the draft or proposed change, and why. */
export const MemoryReject = obj({ entry: MemoryEntryId, reason: opt(MemoryReason) });

/** What a proposed change does to its entry. */
export const MemoryChangeKind = oneOf("edit", "remove");

/**
 * An agent's proposal to change or delete an approved entry, waiting for a person: `was` is the entry's text as it was
 * proposed on, `text` the new one (`was` again for a deletion).
 */
export const MemoryChange = obj({
	id: MemoryEntryId,
	entry: MemoryEntryId,
	kind: MemoryChangeKind,
	target: MemoryTarget,
	type: MemoryType,
	was: MemoryText,
	text: MemoryText,
	createdAt: EpochMs,
});

/** A proposed change (see `MemoryChange`). */
export type MemoryChange = Static<typeof MemoryChange>;

/** What `propose` takes: the entry, draft or waiting change, and its new text; no `text` proposes its deletion. */
export const MemoryPropose = obj({ entry: MemoryEntryId, text: opt(MemoryText), again: opt(bool()) });

/**
 * What `propose` answers: `change` waits for a person, `fresh` when it is a new one; no `change` when `entry` was still
 * a draft or a waiting change itself, which are the agents' to alter.
 */
export const MemoryProposal = obj({ entry: MemoryEntry, change: opt(MemoryChange), fresh: bool() });

/** What a person rejected, so that agents don't ask for the same again: a new entry, or a change to `entry`. */
export const MemoryRejection = obj({
	kind: oneOf("add", "edit", "remove"),
	entry: opt(MemoryEntryId),
	text: MemoryText,
	reason: opt(MemoryReason),
	rejectedAt: EpochMs,
});

/** What a person rejected (see `MemoryRejection`). */
export type MemoryRejection = Static<typeof MemoryRejection>;

/** A memory budget's bounds, in characters. */
export const MEMORY_LIMIT_MIN = 200;
export const MEMORY_LIMIT_MAX = 8_000;

/** One budget, in characters: `MEMORY_LIMIT_MIN` to `MEMORY_LIMIT_MAX`. */
export const MemoryLimit = int({ min: MEMORY_LIMIT_MIN, max: MEMORY_LIMIT_MAX });

/** The agent notes budget until the store says otherwise. */
export const DEFAULT_MEMORY_LIMIT = 2_200;

/** The user profile budget until the store says otherwise. */
export const DEFAULT_USER_LIMIT = 1_375;

/** What `configure` takes: each budget given replaces its own, each left out is kept. */
export const MemoryConfigure = obj({ memoryLimit: opt(MemoryLimit), userLimit: opt(MemoryLimit) });

/** What `configure` takes (see `MemoryConfigure`). */
export type MemoryConfigure = Static<typeof MemoryConfigure>;

/** A store's two budgets, as `configure` answers them. */
export const MemoryLimits = obj({ memoryLimit: MemoryLimit, userLimit: MemoryLimit });

/** A store's two budgets (see `MemoryLimits`). */
export type MemoryLimits = Static<typeof MemoryLimits>;

/** A memory store's id. */
export type MemoryId = IdOf<typeof MemoryKind>;

/**
 * A memory store: approved entries, drafts and proposed changes waiting for a person's review, what a person rejected,
 * and its two budgets. Additive: every store
 * on a session's place chain applies. Read gives the entries; Write lets the agents stage, add, patch and remove;
 * Review (people at Editor, agents at Admin) approves, rejects, edits and configures. Seeded at Pi as "Memory".
 */
export const MemoryKind = memoryPlugin.thing("memory", {
	version: 1,
	make: { atLeast: editor },
	state: {
		entries: arr(MemoryEntry),
		pending: arr(MemoryEntry),
		changes: arr(MemoryChange),
		rejected: arr(MemoryRejection),
		memoryLimit: MemoryLimit,
		userLimit: MemoryLimit,
	},
	methods: {
		/** Stages a draft entry (pending), checked against the budgets and the content scan. Answers the entry. */
		stage: method(MemoryAdd, MemoryEntry),
		/** Adds an entry straight to the store (the auto approval mode). Answers the entry. */
		add: method(MemoryAdd, MemoryEntry),
		/** Proposes an entry's new text, or its deletion, for a person to approve (the review mode); see `MemoryProposal`. */
		propose: method(MemoryPropose, MemoryProposal),
		/**
		 * Moves a pending draft into the entries, or applies a proposed change, checked against the budget; a change whose
		 * entry changed since is refused. Answers the entry (as it was, for a deletion).
		 */
		approve: method(MemoryRef, MemoryEntry),
		/** Drops a pending draft or a proposed change, and remembers it with the reason. Safe to call again. */
		reject: method(MemoryReject, obj({})),
		/** Replaces an entry's text (pending or active), checked by the scan, duplicates and the budget. */
		patch: method(MemoryPatch, MemoryEntry),
		/** Removes an entry (pending or active). Safe to call again. */
		remove: method(MemoryRef, obj({})),
		/** Changes the budgets given, keeping the others. Answers both budgets. */
		configure: method(MemoryConfigure, MemoryLimits),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["entries", "pending", "changes", "rejected", "memoryLimit", "userLimit"],
			atLeast: viewer,
		},
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "stage", "propose", "add", "patch", "remove"],
			atLeast: participant,
		},
		curate: {
			label: messages.message("tickCurate"),
			for: "all",
			gives: ["read", "approve", "reject", "patch", "remove", "configure"],
			atLeast: { people: editor, agents: admin },
		},
	},
	seed: { name: "Memory", input: {} },
});

/** A memory store's id's schema (see `MemoryId`). */
export const MemoryId = str<MemoryId>();

/** A draft's text as one line, as its request's row and card say it. */
export function draftLine(text: string): string {
	const flat = text.replaceAll(/\s+/g, " ").trim();
	return flat.length <= 80 ? flat : `${flat.slice(0, 79)}…`;
}

/**
 * An agent's ask that a person approve or reject a draft it staged, or a `change` it proposed to an approved entry
 * (`entry` is the draft's or the change's id), answered in the asking conversation or the Inbox.
 * It grants nothing: the form approves or rejects through the store's own Review, held as the person at `workspace`,
 * and the answer only records which. Settling it starts no turn of the agent's (`notice: false`).
 */
export const MemoryDraft = memoryPlugin.request("draft", {
	version: 1,
	input: obj({
		store: MemoryId,
		workspace: WorkspaceId,
		entry: MemoryEntryId,
		text: MemoryText,
		change: opt(MemoryChangeKind),
	}),
	answer: obj({ approved: bool() }),
	answeredBy: { atLeast: editor },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("draftTitle"),
	describe: ({ text, change }) =>
		change === undefined ? draftLine(text) : `${change === "remove" ? "Delete" : "Change to"}: ${draftLine(text)}`,
	waiting: "Waiting for a person to approve or reject the draft",
});

/** When an agent's write lands: draft for review, saved directly, or refused. */
export const APPROVALS = ["review", "auto", "off"] as const;

/** An approval mode (one of `APPROVALS`). */
export const Approval = oneOf(...APPROVALS);

/** An approval mode (see `Approval`). */
export type Approval = Static<typeof Approval>;

/** The agent tools' switches, in the order Settings shows them: the tools, then `manage`. */
export const MEMORY_TOOLS = ["add", "patch", "remove", "search", "list"] as const;

/** A memory tool's switch name (one of `MEMORY_TOOLS`). */
export type MemoryTool = (typeof MEMORY_TOOLS)[number];

/** The switches in Settings' order: each tool, then `manage`. */
export const MEMORY_SWITCHES = [...MEMORY_TOOLS, MANAGE] as const;

/** Any memory tools switch. */
export const MemorySwitch = oneOf(...MEMORY_SWITCHES);

/** Any memory tools switch (see `MemorySwitch`). */
export type MemorySwitch = Static<typeof MemorySwitch>;

/** The switches off. */
export const Disabled = arr(MemorySwitch);

/** What `configure` of the tools kind takes. */
export const MemoryToolsChange = obj({ approval: opt(Approval) });

/** What `configure` of the tools kind takes (see `MemoryToolsChange`). */
export type MemoryToolsChange = Static<typeof MemoryToolsChange>;

/** The tools kind's values. */
export const MemoryToolsValues = obj({ approval: Approval });

/** The tools kind's values (see `MemoryToolsValues`). */
export type MemoryToolsValues = Static<typeof MemoryToolsValues>;

/** A memory tools thing's id. */
export type MemoryToolsId = IdOf<typeof MemoryToolsKind>;

/**
 * The memory tools kind: the agents' memory tools (`add`, `patch`, `remove`, `search`, `list`) switched one by one,
 * and the approval mode for their writes. One per place (Override here), seeded in Pi.
 */
export const MemoryToolsKind = memoryPlugin.thing("tools", {
	implements: AgentTools,
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { disabled: Disabled, approval: Approval },
	methods: {
		/** Flips one switch in the value's transaction, the others kept. Answers the switches off. */
		switchTool: method(obj({ tool: MemorySwitch, on: bool() }), Disabled),
		/** Changes the approval mode, keeping the switches. Answers the values. */
		configure: method(MemoryToolsChange, MemoryToolsValues),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["disabled", "approval"], atLeast: viewer },
		use: { label: messages.message("tickWrite"), for: "agents", gives: ["read"], atLeast: viewer },
		edit: {
			label: messages.message("tickCurate"),
			gives: ["read", "switchTool", "configure"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ disabled: opt(Disabled), approval: opt(Approval) }),
	seed: { name: "Memory tools", input: {} },
});

/** A memory tools thing's id's schema (see `MemoryToolsId`). */
export const MemoryToolsId = str<MemoryToolsId>();
