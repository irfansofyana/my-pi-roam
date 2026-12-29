// The learned skills plugin's kinds (`learned-skills.skills`, `learned-skills.tools`): one store per place holding
// agent-written procedures in SKILL.md format (active and drafts awaiting review), and the agent tools kind
// switching the agents' tools and their approval mode. Data only: every facet imports it.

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
import { learnedSkillsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** A skill name's longest text. */
export const SKILL_NAME_MAX = 64;

/** A skill description's longest text (it sits in the prompt index). */
export const SKILL_DESCRIPTION_MAX = 80;

/** A skill body's longest text. */
export const SKILL_BODY_MAX = 24_000;

/** A skill's name: lowercase letters, digits, dots, dashes and underscores. */
export const SkillName = str({ min: 1, max: SKILL_NAME_MAX });

/** A skill's short description, shown in the prompt index. */
export const SkillDescription = str({ min: 1, max: SKILL_DESCRIPTION_MAX });

/** A skill's SKILL.md-format body. */
export const SkillBody = str({ min: 1, max: SKILL_BODY_MAX });

/** An entry's id. */
export const SkillId = str({ min: 1, max: 64 });

/**
 * One learned skill: its SKILL.md-like content; `replaces` only on a draft from before changes were proposed as edits
 * (`SkillChange`), which revises that active skill.
 */
export const Skill = obj({
	id: SkillId,
	name: SkillName,
	description: SkillDescription,
	body: SkillBody,
	createdAt: EpochMs,
	replaces: opt(SkillId),
});

/** One learned skill (see `Skill`). */
export type Skill = Static<typeof Skill>;

/** What `stage` and `add` take: a new skill; `again` saves one whose name a person rejected before. */
export const SkillInput = obj({
	name: SkillName,
	description: SkillDescription,
	body: SkillBody,
	again: opt(bool()),
});

/** What `stage` and `add` take (see `SkillInput`). */
export type SkillInput = Static<typeof SkillInput>;

/** Identifies one skill of a store (active or draft). */
export const SkillRef = obj({ skill: SkillId });

/** Identifies one skill of a store (see `SkillRef`). */
export type SkillRef = Static<typeof SkillRef>;

/** What `patch` takes: the exact `oldText` in the body to replace (it must occur once). */
export const SkillPatch = obj({
	skill: SkillId,
	oldText: str({ min: 1, max: SKILL_BODY_MAX }),
	newText: str({ max: SKILL_BODY_MAX }),
});

/** What `patch` takes (see `SkillPatch`). */
export type SkillPatch = Static<typeof SkillPatch>;

/** The longest reason a person gives with a rejection. */
export const REASON_MAX = 300;

/** Why a person rejected a draft, in their words. */
export const SkillReason = str({ min: 1, max: REASON_MAX });

/** What `reject` takes: the draft or proposed change, and why. */
export const SkillReject = obj({ skill: SkillId, reason: opt(SkillReason) });

/** What a proposed change does to its skill. */
export const SkillChangeKind = oneOf("edit", "remove");

/** One edit of a skill's body: `oldText`, which occurs once in it, becomes `newText`. */
export const SkillEdit = obj({ oldText: str({ min: 1, max: SKILL_BODY_MAX }), newText: str({ max: SKILL_BODY_MAX }) });

/**
 * An agent's proposal to change or delete an active skill, waiting for a person: `edits` in their order, made on the
 * body there is when it is approved (none for a deletion).
 */
export const SkillChange = obj({
	id: SkillId,
	skill: SkillId,
	kind: SkillChangeKind,
	name: SkillName,
	edits: arr(SkillEdit),
	createdAt: EpochMs,
});

/** A proposed change (see `SkillChange`). */
export type SkillChange = Static<typeof SkillChange>;

/** What `propose` takes: the skill, draft or waiting change, and an edit of its body; no `edit` proposes its deletion. */
export const SkillPropose = obj({ skill: SkillId, edit: opt(SkillEdit), again: opt(bool()) });

/**
 * What `propose` answers: the skill as it would be; `change` waits for a person, `fresh` when it is a new one; no
 * `change` when `skill` was still a draft or a waiting change itself, which are the agents' to alter.
 */
export const SkillProposal = obj({ skill: Skill, change: opt(SkillChange), fresh: bool() });

/** What a person rejected: a new skill named `name`, or a change to `skill` (`mark` tells an edit from another). */
export const SkillRejection = obj({
	kind: oneOf("add", "edit", "remove"),
	name: SkillName,
	skill: opt(SkillId),
	mark: opt(str({ max: 64 })),
	reason: opt(SkillReason),
	rejectedAt: EpochMs,
});

/** What a person rejected (see `SkillRejection`). */
export type SkillRejection = Static<typeof SkillRejection>;

/** How many active skills a store lists, at most. */
export const ACTIVE_MIN = 1;
export const ACTIVE_MAX = 200;
export const DEFAULT_MAX_ACTIVE = 30;

/** An active skill limit. */
export const SkillMaxActive = int({ min: ACTIVE_MIN, max: ACTIVE_MAX });

/** The index character budget's bounds. */
export const INDEX_MIN = 200;
export const INDEX_MAX = 8_000;
export const DEFAULT_INDEX_LIMIT = 2_000;

/** An index character budget. */
export const SkillIndexLimit = int({ min: INDEX_MIN, max: INDEX_MAX });

/** What `configure` takes: each limit given replaces its own, each left out is kept. */
export const SkillConfigure = obj({ maxActive: opt(SkillMaxActive), indexLimit: opt(SkillIndexLimit) });

/** What `configure` takes (see `SkillConfigure`). */
export type SkillConfigure = Static<typeof SkillConfigure>;

/** A store's two limits, as `configure` answers them. */
export const SkillLimits = obj({ maxActive: SkillMaxActive, indexLimit: SkillIndexLimit });

/** A store's two limits (see `SkillLimits`). */
export type SkillLimits = Static<typeof SkillLimits>;

/** A learned skills store's id. */
export type SkillsId = IdOf<typeof SkillsKind>;

/**
 * A learned skills store: active skills, drafts and proposed changes awaiting review, what a person rejected, and its
 * two limits. Additive: every store on a
 * session's place chain applies. Read gives the skills; Write lets the agents stage, propose, add, patch and remove;
 * Review (people at Editor, agents at Admin) approves, rejects, edits and configures. Seeded at Pi as "Learned skills".
 */
export const SkillsKind = learnedSkillsPlugin.thing("skills", {
	version: 1,
	make: { atLeast: editor },
	state: {
		active: arr(Skill),
		pending: arr(Skill),
		changes: arr(SkillChange),
		rejected: arr(SkillRejection),
		maxActive: SkillMaxActive,
		indexLimit: SkillIndexLimit,
	},
	methods: {
		/** Stages a new draft skill, checked by the scan and unique names. Answers the draft. */
		stage: method(SkillInput, Skill),
		/** Adds an active skill (auto mode), checked by the limits and the scan. Answers the skill. */
		add: method(SkillInput, Skill),
		/**
		 * Moves a draft into the active skills, or makes a proposed change on the skill as it is now, checked by the limits;
		 * edits that no longer fit it are refused. Answers the skill (as it was, for a deletion).
		 */
		approve: method(SkillRef, Skill),
		/** Drops a pending draft or a proposed change, and remembers it with the reason. Safe to call again. */
		reject: method(SkillReject, obj({})),
		/** Replaces `oldText` in a skill's body directly (auto mode). Answers the skill. */
		patch: method(SkillPatch, Skill),
		/** Proposes an edit of an active skill, or its deletion, for a person to approve (review mode); see `SkillProposal`. */
		propose: method(SkillPropose, SkillProposal),
		/** Removes an active skill or a draft; removing an active skill drops the changes proposed to it too. Safe to repeat. */
		remove: method(SkillRef, obj({})),
		/** Changes the limits given, keeping the others. Answers both limits. */
		configure: method(SkillConfigure, SkillLimits),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["active", "pending", "changes", "rejected", "maxActive", "indexLimit"],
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
	seed: { name: "Learned skills", input: {} },
});

/** A learned skills store's id's schema (see `SkillsId`). */
export const SkillsId = str<SkillsId>();

/**
 * An agent's ask that a person approve or reject a draft skill it staged, or a `change` it proposed to an active skill
 * (`skill` is the draft's or the change's id), answered in the asking conversation or the Inbox. It grants nothing: the form approves or rejects through the
 * store's own Review, held as the person at `workspace`, and the answer only records which. Settling it starts no turn
 * of the agent's (`notice: false`).
 */
export const SkillDraft = learnedSkillsPlugin.request("draft", {
	version: 1,
	input: obj({
		store: SkillsId,
		workspace: WorkspaceId,
		skill: SkillId,
		name: SkillName,
		description: SkillDescription,
		change: opt(SkillChangeKind),
	}),
	answer: obj({ approved: bool() }),
	answeredBy: { atLeast: editor },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("draftTitle"),
	describe: ({ name, description, change }) =>
		`${change === undefined ? "" : change === "remove" ? "Delete " : "Change "}${name}: ${description}`,
	waiting: "Waiting for a person to approve or reject the draft",
});

/** When an agent's write lands: draft for review, saved directly, or refused. */
export const APPROVALS = ["review", "auto", "off"] as const;

/** An approval mode (one of `APPROVALS`). */
export const Approval = oneOf(...APPROVALS);

/** An approval mode (see `Approval`). */
export type Approval = Static<typeof Approval>;

/** The agent tools' switches, in the order Settings shows them: the tools, then `manage`. */
export const SKILL_TOOLS = ["create", "patch", "view", "list", "remove"] as const;

/** A learned skills tool's switch name (one of `SKILL_TOOLS`). */
export type SkillTool = (typeof SKILL_TOOLS)[number];

/** The switches in Settings' order: each tool, then `manage`. */
export const SKILL_SWITCHES = [...SKILL_TOOLS, MANAGE] as const;

/** Any learned skills tools switch. */
export const SkillSwitch = oneOf(...SKILL_SWITCHES);

/** Any learned skills tools switch (see `SkillSwitch`). */
export type SkillSwitch = Static<typeof SkillSwitch>;

/** The switches off. */
export const Disabled = arr(SkillSwitch);

/** What `configure` of the tools kind takes. */
export const SkillToolsChange = obj({ approval: opt(Approval) });

/** What `configure` of the tools kind takes (see `SkillToolsChange`). */
export type SkillToolsChange = Static<typeof SkillToolsChange>;

/** The tools kind's values. */
export const SkillToolsValues = obj({ approval: Approval });

/** The tools kind's values (see `SkillToolsValues`). */
export type SkillToolsValues = Static<typeof SkillToolsValues>;

/** A learned skills tools thing's id. */
export type SkillToolsId = IdOf<typeof SkillToolsKind>;

/**
 * The learned skills tools kind: the agents' tools (`create`, `patch`, `view`, `list`, `remove`) switched one by one,
 * and the approval mode for their writes. One per place (Override here), seeded in Pi.
 */
export const SkillToolsKind = learnedSkillsPlugin.thing("tools", {
	implements: AgentTools,
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { disabled: Disabled, approval: Approval },
	methods: {
		/** Flips one switch in the value's transaction, the others kept. Answers the switches off. */
		switchTool: method(obj({ tool: SkillSwitch, on: bool() }), Disabled),
		/** Changes the approval mode, keeping the switches. Answers the values. */
		configure: method(SkillToolsChange, SkillToolsValues),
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
	seed: { name: "Learned skills tools", input: {} },
});

/** A learned skills tools thing's id's schema (see `SkillToolsId`). */
export const SkillToolsId = str<SkillToolsId>();
