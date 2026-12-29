// The learned skills plugin on the server: the skills store kind (`learned-skills.skills`) over one value per thing
// kept by the base (`SkillValues`: active skills, pending drafts and limits), and the tools kind over its switches
// and approval mode. The things layer makes, moves and retires things; the base keeps the values in Pi's store.

import { arr, defineFacet, epochNow, invalid, obj, type Static, uuidv7 } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	Approval,
	DEFAULT_INDEX_LIMIT,
	DEFAULT_MAX_ACTIVE,
	Disabled,
	SKILL_BODY_MAX,
	SKILL_DESCRIPTION_MAX,
	SKILL_NAME_MAX,
	SKILL_SWITCHES,
	Skill,
	SkillDraft,
	SkillIndexLimit,
	type SkillInput,
	type SkillLimits,
	SkillMaxActive,
	type SkillSwitch,
	SkillsKind,
	SkillToolsKind,
} from "./contract.ts";
import { checkText } from "./guard.ts";
import { learnedSkillsPlugin } from "./plugin.ts";

/** A store's value: its active skills, its pending drafts and its limits. */
const StoredSkills = obj({
	active: arr(Skill),
	pending: arr(Skill),
	maxActive: SkillMaxActive,
	indexLimit: SkillIndexLimit,
});

/** One store's value, keyed by the store thing's id. */
const SkillValues = learnedSkillsPlugin.thingValue(SkillsKind, "store", {
	version: 1,
	schema: StoredSkills,
	empty: {
		active: [],
		pending: [],
		maxActive: DEFAULT_MAX_ACTIVE,
		indexLimit: DEFAULT_INDEX_LIMIT,
	},
});

/** The switches the kind knows among `names`, in its order (`manage` last), each once. */
const inKindOrder = (names: readonly string[]): SkillSwitch[] => SKILL_SWITCHES.filter((name) => names.includes(name));

/** The characters `skill` costs in the prompt index. */
function indexCost(skill: Pick<Skill, "name" | "description">): number {
	return skill.name.length + skill.description.length + 4;
}

/** The characters `list`'s skills cost in the prompt index. */
function indexChars(list: readonly Skill[]): number {
	return list.reduce((total, skill) => total + indexCost(skill), 0);
}

/** `value`'s index budget check for `next` active skills. */
function checkIndex(value: Static<typeof StoredSkills>, next: readonly Skill[]): void {
	if (next.length > value.maxActive) {
		throw invalid(
			"args",
			`learned-skills: at most ${value.maxActive} active skills fit here (${next.length} would apply); ` +
				"delete or shorten skills first",
		);
	}
	const chars = indexChars(next);
	if (chars > value.indexLimit) {
		throw invalid(
			"args",
			`learned-skills: the index budget is full (${chars}/${value.indexLimit} chars); shorten descriptions or ` +
				`delete skills first (free at least ${chars - value.indexLimit} chars)`,
		);
	}
}

/** `input` validated and normalized: name trimmed and lowercase, description one line, body trimmed. */
function cleanInput(input: SkillInput): Pick<Skill, "name" | "description" | "body"> {
	const name = input.name.trim().toLowerCase();
	if (!/^[a-z0-9][a-z0-9._-]*$/.test(name)) {
		throw invalid(
			"args",
			"learned-skills: a skill name holds lowercase letters, digits, dots, dashes and underscores, starting with a letter or digit",
		);
	}
	if (name.length > SKILL_NAME_MAX)
		throw invalid("args", `learned-skills: a skill name is at most ${SKILL_NAME_MAX} characters`);
	const description = input.description.trim().replaceAll(/\s+/g, " ");
	if (description.length === 0) throw invalid("args", "learned-skills: the description is empty");
	if (description.length > SKILL_DESCRIPTION_MAX) {
		throw invalid("args", `learned-skills: the description is at most ${SKILL_DESCRIPTION_MAX} characters`);
	}
	const whyDescription = checkText(description, SKILL_DESCRIPTION_MAX);
	if (whyDescription !== undefined) throw invalid("args", `learned-skills: description: ${whyDescription}`);
	const body = input.body.trim();
	const whyBody = checkText(body, SKILL_BODY_MAX);
	if (whyBody !== undefined) throw invalid("args", `learned-skills: body: ${whyBody}`);
	return { name, description, body };
}

/** The name clash among `list`, ignoring `exceptId`. */
function nameClash(list: readonly Skill[], name: string, exceptId?: string): Skill | undefined {
	return list.find((skill) => skill.id !== exceptId && skill.name.toLowerCase() === name.toLowerCase());
}

/** A fresh skill, its id minted in v7 order. */
function mint(parts: Pick<Skill, "name" | "description" | "body">): Skill {
	return { ...parts, id: uuidv7(), createdAt: epochNow() };
}

/** A store's value before its first write. */
function emptyValue(): Static<typeof StoredSkills> {
	return { active: [], pending: [], maxActive: DEFAULT_MAX_ACTIVE, indexLimit: DEFAULT_INDEX_LIMIT };
}

/** The replacement of `oldText` with `newText` in `body`; `oldText` must occur exactly once. */
function replaceOnce(body: string, oldText: string, newText: string): string {
	const first = body.indexOf(oldText);
	if (first < 0 || body.indexOf(oldText, first + 1) >= 0) {
		throw invalid("args", "learned-skills: `oldText` must occur exactly once in the skill's body");
	}
	const next = `${body.slice(0, first)}${newText}${body.slice(first + oldText.length)}`;
	if (next.length > SKILL_BODY_MAX) {
		throw invalid("args", `learned-skills: the body is ${next.length} characters; the limit is ${SKILL_BODY_MAX}`);
	}
	const why = checkText(next, SKILL_BODY_MAX);
	if (why !== undefined) throw invalid("args", `learned-skills: body: ${why}`);
	return next;
}

export default defineFacet((host, self) => {
	serveRequestTypes(self, [SkillDraft]);
	thingServer(host, SkillsKind, {
		values: [SkillValues],
		implement: ({ thing, self }) => {
			const values = SkillValues.at(self, thing);
			return {
				active: () => self.derive([values.value], ([{ active }]) => active),
				pending: () => self.derive([values.value], ([{ pending }]) => pending),
				maxActive: () => self.derive([values.value], ([{ maxActive }]) => maxActive),
				indexLimit: () => self.derive([values.value], ([{ indexLimit }]) => indexLimit),
				stage: async (input, ctx) => {
					const parts = cleanInput(input);
					let created: Skill | undefined;
					await values.update((current) => {
						if (nameClash(current.active, parts.name) ?? nameClash(current.pending, parts.name)) {
							throw invalid(
								"args",
								`learned-skills: a skill named ${parts.name} already exists; patch it instead`,
							);
						}
						created = mint(parts);
						current.pending = [...current.pending, created];
						return current;
					}, ctx);
					return { ...created! };
				},
				add: async (input, ctx) => {
					const parts = cleanInput(input);
					let created: Skill | undefined;
					await values.update((current) => {
						if (nameClash(current.active, parts.name) ?? nameClash(current.pending, parts.name)) {
							throw invalid(
								"args",
								`learned-skills: a skill named ${parts.name} already exists; patch it instead`,
							);
						}
						const next = mint(parts);
						checkIndex(current, [...current.active, next]);
						created = next;
						current.active = [...current.active, next];
						return current;
					}, ctx);
					return { ...created! };
				},
				approve: async ({ skill }, ctx) => {
					let approved: Skill | undefined;
					await values.update((current) => {
						const draft = current.pending.find((one) => one.id === skill);
						if (draft === undefined) throw invalid("args", `learned-skills: no pending draft ${skill}`);
						if (draft.replaces !== undefined) {
							const index = current.active.findIndex((one) => one.id === draft.replaces);
							if (index < 0) {
								throw invalid("args", `learned-skills: the skill ${draft.replaces} this draft revises is gone`);
							}
							const { replaces: target, ...rest } = draft;
							const plain: Skill = { ...rest, id: target };
							const next = current.active.map((one, i) => (i === index ? plain : one));
							checkIndex(current, next);
							approved = { ...plain };
							current.active = next;
						} else {
							const { replaces: _replaces, ...rest } = draft;
							const plain: Skill = { ...rest };
							checkIndex(current, [...current.active, plain]);
							approved = { ...plain };
							current.active = [...current.active, plain];
						}
						current.pending = current.pending.filter((one) => one.id !== skill);
						return current;
					}, ctx);
					return { ...approved! };
				},
				reject: async ({ skill }, ctx) => {
					await values.update((current) => {
						if (current.pending.some((one) => one.id === skill)) {
							current.pending = current.pending.filter((one) => one.id !== skill);
						}
						return current;
					}, ctx);
					return {};
				},
				patch: async ({ skill, oldText, newText }, ctx) => {
					let patched: Skill | undefined;
					await values.update((current) => {
						const active = current.active.find((one) => one.id === skill);
						const draft = active === undefined ? current.pending.find((one) => one.id === skill) : undefined;
						const found = active ?? draft;
						if (found === undefined) throw invalid("args", `learned-skills: no skill ${skill}`);
						const updated: Skill = { ...found, body: replaceOnce(found.body, oldText, newText) };
						if (active !== undefined) {
							const next = current.active.map((one) => (one.id === skill ? updated : one));
							checkIndex(current, next);
							current.active = next;
						} else {
							current.pending = current.pending.map((one) => (one.id === skill ? updated : one));
						}
						patched = { ...updated };
						return current;
					}, ctx);
					return { ...patched! };
				},
				revise: async ({ skill, oldText, newText }, ctx) => {
					let revised: Skill | undefined;
					await values.update((current) => {
						const draft = current.pending.find((one) => one.id === skill);
						if (draft !== undefined) {
							const updated: Skill = { ...draft, body: replaceOnce(draft.body, oldText, newText) };
							current.pending = current.pending.map((one) => (one.id === skill ? updated : one));
							revised = { ...updated };
							return current;
						}
						const active = current.active.find((one) => one.id === skill);
						if (active === undefined) throw invalid("args", `learned-skills: no skill ${skill}`);
						const revision: Skill = {
							...active,
							id: uuidv7(),
							body: replaceOnce(active.body, oldText, newText),
							createdAt: epochNow(),
							replaces: active.id,
						};
						current.pending = [...current.pending, revision];
						revised = { ...revision };
						return current;
					}, ctx);
					return { ...revised! };
				},
				remove: async ({ skill }, ctx) => {
					await values.update((current) => {
						if (current.active.some((one) => one.id === skill)) {
							current.active = current.active.filter((one) => one.id !== skill);
							current.pending = current.pending.filter((one) => one.replaces !== skill);
						} else if (current.pending.some((one) => one.id === skill)) {
							current.pending = current.pending.filter((one) => one.id !== skill);
						}
						return current;
					}, ctx);
					return {};
				},
				configure: async (change, ctx) => {
					let limits: Static<typeof SkillLimits> = {
						maxActive: DEFAULT_MAX_ACTIVE,
						indexLimit: DEFAULT_INDEX_LIMIT,
					};
					await values.update((current) => {
						current.maxActive = change.maxActive ?? current.maxActive;
						current.indexLimit = change.indexLimit ?? current.indexLimit;
						limits = { maxActive: current.maxActive, indexLimit: current.indexLimit };
						return current;
					}, ctx);
					return limits;
				},
			};
		},
		/** A new store starts with the default limits. */
		making: async ({ thing }, ctx) => {
			await SkillValues.start(thing, emptyValue(), ctx);
		},
	});

	/** Each learned skills tools thing's switches and approval mode. */
	const ToolsSettings = learnedSkillsPlugin.thingValue(SkillToolsKind, "settings", {
		version: 1,
		schema: obj({ disabled: Disabled, approval: Approval }),
		empty: { disabled: [], approval: "review" },
	});

	thingServer(host, SkillToolsKind, {
		values: [ToolsSettings],
		implement: ({ thing, self }) => {
			const settings = ToolsSettings.at(self, thing);
			return {
				disabled: () => self.derive([settings.value], ([{ disabled }]) => inKindOrder(disabled)),
				approval: () => self.derive([settings.value], ([{ approval }]) => approval),
				switchTool: async ({ tool, on }, ctx) => {
					let written: SkillSwitch[] = [];
					await settings.update((current) => {
						const off = inKindOrder(current.disabled);
						written = inKindOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
						current.disabled = [...written];
						return current;
					}, ctx);
					return written;
				},
				configure: async (change, ctx) => {
					let approval: Approval = "review";
					await settings.update((current) => {
						current.approval = change.approval ?? current.approval;
						approval = current.approval;
						return current;
					}, ctx);
					return { approval };
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await ToolsSettings.start(
				thing,
				{
					disabled: inKindOrder(input.disabled ?? []),
					approval: input.approval ?? "review",
				},
				ctx,
			);
		},
	});
});
