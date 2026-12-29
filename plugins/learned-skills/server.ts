// The learned skills plugin on the server: the skills store kind (`learned-skills.skills`) over one value per thing
// kept by the base (`SkillValues`: active skills, pending drafts and limits), and the tools kind over its switches
// and approval mode. The things layer makes, moves and retires things; the base keeps the values in Pi's store.

import { createHash } from "node:crypto";
import {
	arr,
	type Ctx,
	defineFacet,
	epochNow,
	invalid,
	obj,
	opt,
	type PiRoamPrincipal,
	type Static,
	str,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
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
	SkillChange,
	SkillDraft,
	SkillId,
	SkillIndexLimit,
	type SkillInput,
	type SkillLimits,
	SkillMaxActive,
	SkillRejection,
	type SkillSwitch,
	SkillsKind,
	SkillToolsKind,
} from "./contract.ts";
import { applyEdits, type Edit } from "./edits.ts";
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

/**
 * What agents proposed to change and what a person rejected: a value of its own beside the skills, so theirs keeps its
 * first version (a stored value that moved on can't be read by the code before it).
 */
const StoredReview = obj({
	changes: arr(SkillChange),
	rejected: arr(SkillRejection),
	/** The body each edit being approved leaves its skill with, hashed (see `approve`). */
	applying: opt(arr(obj({ change: SkillId, result: str({ max: 64 }) }))),
});

/** The changes being approved now. */
const approving = new Set<string>();

/** `text`'s hash. */
const hashOf = (text: string) => createHash("sha256").update(text).digest("hex");

/** One store's proposed changes and rejections, keyed by the store thing's id. */
const ReviewValues = learnedSkillsPlugin.thingValue(SkillsKind, "review", {
	version: 1,
	schema: StoredReview,
	empty: { changes: [], rejected: [] },
});

/** How many rejections a store remembers; the oldest go first. */
const REJECTED_MAX = 50;

/** What a rejection is of (see `SkillRejection`). */
type Rejected = Pick<SkillRejection, "kind" | "name" | "skill" | "mark">;

/** A change as its rejection names it. */
function rejectedChange(change: Pick<SkillChange, "kind" | "name" | "skill" | "edits">): Rejected {
	const { kind, name, skill, edits } = change;
	if (kind === "remove") return { kind, name, skill };
	return { kind, name, skill, mark: hashOf(JSON.stringify(edits)) };
}

/** Whether `one` is the rejection of the same thing as `what`: a new skill by its name, a change by its skill. */
function isRejectionOf(one: SkillRejection, what: Rejected): boolean {
	if (one.kind !== what.kind) return false;
	return what.kind === "add" ? one.name === what.name : one.skill === what.skill && one.mark === what.mark;
}

/** The refusal of what a person rejected before, with their reason, unless it is asked for `again`. */
function refuseRejected(rejected: readonly SkillRejection[], what: Rejected, again: boolean | undefined): void {
	const before = rejected.find((one) => isRejectionOf(one, what));
	if (before === undefined || again === true) return;
	const noun = {
		add: `a skill named ${what.name}`,
		edit: `this change to ${what.name}`,
		remove: `deleting ${what.name}`,
	}[what.kind];
	const why = before.reason === undefined ? "" : ` (their reason: ${before.reason})`;
	const unless =
		what.kind === "add"
			? "unless this one answers their reason or the person asks for it now"
			: "unless the person asks for it now";
	throw invalid(
		"args",
		`learned-skills: a person rejected ${noun} before${why}; leave it, ${unless}: then pass \`again: true\``,
	);
}

/** `body` after `edits`, checked as a body; refused when they no longer fit it. */
function editedBody(body: string, edits: readonly Edit[]): string {
	const next = applyEdits(body, edits);
	if (next === undefined) {
		throw invalid(
			"args",
			"learned-skills: the skill changed and this no longer fits it; reject it and ask for a new one",
		);
	}
	const why = next.length === 0 ? "it would be empty" : checkText(next, SKILL_BODY_MAX);
	if (why !== undefined) throw invalid("args", `learned-skills: body: ${why}`);
	return next;
}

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
		values: [SkillValues, ReviewValues],
		implement: ({ thing, self }) => {
			const values = SkillValues.at(self, thing);
			const review = ReviewValues.at(self, thing);
			/** Forgets the rejection of what was asked for again. */
			const forget = async (what: Rejected, ctx: Ctx<PiRoamPrincipal>) => {
				if (!review.value.value.rejected.some((one) => isRejectionOf(one, what))) return;
				await review.update((current) => {
					current.rejected = current.rejected.filter((one) => !isRejectionOf(one, what));
					return current;
				}, ctx);
			};
			/** Makes `change` on its skill as it is now, unless that has the body `applied` already. */
			const apply = async (
				change: SkillChange,
				applied: string | undefined,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<Skill> => {
				let skill: Skill | undefined;
				await values.update((current) => {
					const found = current.active.find((one) => one.id === change.skill);
					if (found === undefined) {
						throw invalid("args", "learned-skills: the skill this changes is gone; reject the change");
					}
					if (change.kind === "remove") {
						skill = { ...found };
						current.active = current.active.filter((one) => one.id !== change.skill);
						return current;
					}
					if (hashOf(found.body) === applied) {
						skill = { ...found };
						return current;
					}
					const next: Skill = { ...found, body: editedBody(found.body, change.edits) };
					skill = { ...next };
					current.active = current.active.map((one) => (one.id === next.id ? next : one));
					return current;
				}, ctx);
				return skill!;
			};
			/** Drops the changes proposed to `skill`, which is gone, or the change `skill` is itself. */
			const dropChanges = async (skill: string, ctx: Ctx<PiRoamPrincipal>) => {
				if (!review.value.value.changes.some((one) => one.skill === skill || one.id === skill)) return;
				await review.update((current) => {
					current.changes = current.changes.filter((one) => one.skill !== skill && one.id !== skill);
					return current;
				}, ctx);
			};
			return {
				changes: () => self.derive([review.value], ([{ changes }]) => changes),
				rejected: () => self.derive([review.value], ([{ rejected }]) => rejected),
				active: () => self.derive([values.value], ([{ active }]) => active),
				pending: () => self.derive([values.value], ([{ pending }]) => pending),
				maxActive: () => self.derive([values.value], ([{ maxActive }]) => maxActive),
				indexLimit: () => self.derive([values.value], ([{ indexLimit }]) => indexLimit),
				stage: async (input, ctx) => {
					const parts = cleanInput(input);
					const what = { kind: "add", name: parts.name } as const;
					refuseRejected(review.value.value.rejected, what, input.again);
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
					await forget(what, ctx);
					return { ...created! };
				},
				add: async (input, ctx) => {
					const parts = cleanInput(input);
					const what = { kind: "add", name: parts.name } as const;
					refuseRejected(review.value.value.rejected, what, input.again);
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
					await forget(what, ctx);
					return { ...created! };
				},
				approve: async ({ skill }, ctx) => {
					if (review.value.value.changes.some((one) => one.id === skill)) {
						// It leaves the list only once it is made: a server that stops in between still has it, and
						// `applying` tells the next approval whether it was made, so none is made twice.
						if (approving.has(skill)) throw invalid("args", "learned-skills: this change is being approved");
						approving.add(skill);
						try {
							let change: SkillChange | undefined;
							let applied: string | undefined;
							await review.update((current) => {
								const found = current.changes.find((one) => one.id === skill);
								if (found === undefined) return current;
								change = { ...found, edits: found.edits.map((edit) => ({ ...edit })) };
								const body = values.value.value.active.find((one) => one.id === found.skill)?.body;
								const kept = (current.applying ?? []).filter((one) => one.change !== skill);
								applied = current.applying?.find((one) => one.change === skill)?.result;
								if (found.kind === "remove" || body === undefined || hashOf(body) === applied) return current;
								const next = applyEdits(body, found.edits);
								current.applying =
									next === undefined ? kept : [...kept, { change: skill, result: hashOf(next) }];
								return current;
							}, ctx);
							if (change === undefined) {
								throw invalid("args", "learned-skills: this change is no longer waiting");
							}
							const made = change;
							const changed = await apply(made, applied, ctx);
							await review.update((current) => {
								current.changes = current.changes.flatMap((one) => {
									if (made.kind === "remove" && one.skill === made.skill) return [];
									if (one.id !== made.id) return [one];
									// An edit an agent added meanwhile was not in what the person approved: it waits on.
									const added = one.edits.slice(made.edits.length);
									return added.length === 0 ? [] : [{ ...one, edits: added }];
								});
								current.applying = (current.applying ?? []).filter((one) => one.change !== skill);
								return current;
							}, ctx);
							return changed;
						} finally {
							approving.delete(skill);
						}
					}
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
				reject: async ({ skill, reason }, ctx) => {
					if (approving.has(skill)) throw invalid("args", "learned-skills: this change is being approved");
					let what: Rejected | undefined;
					let dropped = false;
					await values.update((current) => {
						const draft = current.pending.find((one) => one.id === skill);
						if (draft !== undefined) {
							dropped = true;
							if (draft.replaces === undefined) what = { kind: "add", name: draft.name };
							current.pending = current.pending.filter((one) => one.id !== skill);
						}
						return current;
					}, ctx);
					if (dropped && what === undefined) return {};
					if (!dropped && !review.value.value.changes.some((one) => one.id === skill)) return {};
					const why = reason?.trim();
					await review.update((current) => {
						const change = current.changes.find((one) => one.id === skill);
						if (change !== undefined) {
							what = rejectedChange(change);
							current.changes = current.changes.filter((one) => one.id !== skill);
						}
						if (what === undefined) return current;
						const now = what;
						current.rejected = [
							...current.rejected.filter((one) => !isRejectionOf(one, now)),
							{ ...now, ...(why ? { reason: why } : {}), rejectedAt: epochNow() },
						].slice(-REJECTED_MAX);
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
				propose: async ({ skill, edit, again }, ctx) => {
					const { active, pending } = values.value.value;
					const draft = pending.find((one) => one.id === skill);
					if (draft !== undefined) {
						// Nobody approved a draft yet: it is altered as it waits, and its own ask shows it.
						let altered: Skill = { ...draft };
						await values.update((current) => {
							const at = current.pending.find((one) => one.id === skill);
							if (at === undefined) throw invalid("args", `learned-skills: no skill ${skill}`);
							if (edit === undefined) {
								current.pending = current.pending.filter((one) => one.id !== skill);
								return current;
							}
							altered = { ...at, body: replaceOnce(at.body, edit.oldText, edit.newText) };
							current.pending = current.pending.map((one) => (one.id === skill ? altered : one));
							return current;
						}, ctx);
						return { skill: { ...altered }, fresh: false };
					}
					const waiting = review.value.value.changes.find((one) => one.id === skill);
					const found = active.find((one) => one.id === (waiting?.skill ?? skill));
					if (found === undefined) throw invalid("args", `learned-skills: no skill ${skill}`);
					if (waiting !== undefined && edit === undefined) {
						await review.update((current) => {
							current.changes = current.changes.filter((one) => one.id !== skill);
							return current;
						}, ctx);
						return { skill: { ...found }, fresh: false };
					}
					if (waiting?.kind === "remove") {
						throw invalid("args", "learned-skills: that change deletes the skill; edit the skill itself instead");
					}
					const kind = edit === undefined ? ("remove" as const) : ("edit" as const);
					let body = found.body;
					let change: SkillChange | undefined;
					let fresh = false;
					await review.update((current) => {
						// Added to the change as it is here, not as it was read: edits sent together all stay.
						const before = current.changes.find((one) => one.id === skill);
						if (waiting !== undefined && before === undefined) {
							throw invalid("args", "learned-skills: this change is no longer waiting; list the skills again");
						}
						const edits = [...(before?.edits ?? []), ...(edit === undefined ? [] : [edit])].map((one) => ({
							...one,
						}));
						body = found.body;
						for (const one of edits) body = replaceOnce(body, one.oldText, one.newText);
						if (body.trim().length === 0) throw invalid("args", "learned-skills: the body would be empty");
						const what = rejectedChange({ kind, name: found.name, skill: found.id, edits });
						refuseRejected(current.rejected, what, again);
						const kept =
							before ??
							current.changes.find((one) =>
								isRejectionOf({ ...rejectedChange(one), rejectedAt: epochNow() }, what),
							);
						fresh = kept === undefined;
						const made: SkillChange = {
							id: kept?.id ?? uuidv7(),
							skill: found.id,
							kind,
							name: found.name,
							edits,
							createdAt: kept?.createdAt ?? epochNow(),
						};
						change = made;
						current.changes = fresh
							? [...current.changes, made]
							: current.changes.map((one) => (one.id === made.id ? made : one));
						current.rejected = current.rejected.filter((one) => !isRejectionOf(one, what));
						return current;
					}, ctx);
					return { skill: { ...found, body }, change: { ...change! }, fresh };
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
					await dropChanges(skill, ctx);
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
