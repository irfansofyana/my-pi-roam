// The memory plugin on the server: the memory store kind (`memory.memory`) over one value per thing kept by the
// base (`MemoryValues`: entries, pending drafts and budgets), and the memory tools kind (`memory.tools`) over its
// switches and approval mode (`MemoryToolsSettings`). The things layer makes, moves and retires things; the base
// keeps the values in the Pi's store.

import {
	arr,
	type Ctx,
	defineFacet,
	epochNow,
	invalid,
	obj,
	type PiRoamPrincipal,
	type Static,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	Approval,
	DEFAULT_MEMORY_LIMIT,
	DEFAULT_USER_LIMIT,
	Disabled,
	MEMORY_SWITCHES,
	MEMORY_TEXT_MAX,
	type MemoryAdd,
	MemoryChange,
	MemoryDraft,
	type MemoryEntry,
	MemoryEntry as MemoryEntrySchema,
	MemoryKind,
	MemoryLimit,
	MemoryRejection,
	type MemorySwitch,
	type MemoryTarget,
	MemoryToolsKind,
} from "./contract.ts";
import { checkText } from "./guard.ts";
import { memoryPlugin } from "./plugin.ts";

/** A store's value: its entries, its pending drafts and its two budgets. */
const StoredMemory = obj({
	entries: arr(MemoryEntrySchema),
	pending: arr(MemoryEntrySchema),
	memoryLimit: MemoryLimit,
	userLimit: MemoryLimit,
});

/** One memory store's value, keyed by the store thing's id. */
const MemoryValues = memoryPlugin.thingValue(MemoryKind, "store", {
	version: 1,
	schema: StoredMemory,
	empty: { entries: [], pending: [], memoryLimit: DEFAULT_MEMORY_LIMIT, userLimit: DEFAULT_USER_LIMIT },
});

/**
 * What agents proposed to change and what a person rejected: a value of its own beside the entries, so theirs keeps its
 * first version (a stored value that moved on can't be read by the code before it).
 */
const StoredReview = obj({ changes: arr(MemoryChange), rejected: arr(MemoryRejection) });

/** One memory store's proposed changes and rejections, keyed by the store thing's id. */
const ReviewValues = memoryPlugin.thingValue(MemoryKind, "review", {
	version: 1,
	schema: StoredReview,
	empty: { changes: [], rejected: [] },
});

/** The changes being approved now. */
const approving = new Set<string>();

/** How many rejections a store remembers; the oldest go first. */
const REJECTED_MAX = 50;

/** `text` as rejections are compared: a different case, spacing or closing punctuation is the same memory. */
function sameText(text: string): string {
	return text
		.toLowerCase()
		.replaceAll(/\s+/g, " ")
		.replace(/[\s.!;,]+$/, "")
		.trim();
}

/** Whether `one` is the rejection of the same thing as `what`. */
function isRejectionOf(one: MemoryRejection, what: Pick<MemoryRejection, "kind" | "entry" | "text">): boolean {
	if (one.kind !== what.kind || one.entry !== what.entry) return false;
	return what.kind === "remove" || sameText(one.text) === sameText(what.text);
}

/** The refusal of what a person rejected before, with their reason, unless it is asked for `again`. */
function refuseRejected(
	rejected: readonly MemoryRejection[],
	what: Pick<MemoryRejection, "kind" | "entry" | "text">,
	again: boolean | undefined,
): void {
	const before = rejected.find((one) => isRejectionOf(one, what));
	if (before === undefined || again === true) return;
	const noun = { add: "this memory", edit: "this change", remove: "deleting this memory" }[what.kind];
	const why = before.reason === undefined ? "" : ` (their reason: ${before.reason})`;
	throw invalid(
		"args",
		`memory: a person rejected ${noun} before${why}; leave it, unless the person asks for it now: then pass \`again: true\``,
	);
}

/** The switches the kind knows among `names`, in its order (`manage` last), each once. */
const inKindOrder = (names: readonly string[]): MemorySwitch[] =>
	MEMORY_SWITCHES.filter((name) => names.includes(name));

/** The characters `list` uses for `target`. */
function usedChars(list: readonly MemoryEntry[], target: MemoryTarget): number {
	return list.reduce((total, entry) => total + (entry.target === target ? entry.text.length : 0), 0);
}

/** The budget for `target`. */
function limitFor(value: Static<typeof StoredMemory>, target: MemoryTarget): number {
	return target === "memory" ? value.memoryLimit : value.userLimit;
}

/** The person's words for `target`. */
function targetName(target: MemoryTarget): string {
	return target === "memory" ? "agent notes" : "user profile";
}

/** The refusal when `target` would pass its budget: usage, limit and how much to free. */
function overBudget(value: Static<typeof StoredMemory>, target: MemoryTarget, extra: number): never | undefined {
	const used = usedChars(value.entries, target) + usedChars(value.pending, target) + extra;
	const limit = limitFor(value, target);
	if (used <= limit) return undefined;
	throw invalid(
		"args",
		`memory: the ${targetName(target)} budget is full (${used}/${limit} chars); remove or shorten entries first ` +
			`(free at least ${used - limit} chars)`,
	);
}

/** The refusal when `text` duplicates an entry among `list` (other than `exceptId`). */
function duplicateIn(list: readonly MemoryEntry[], text: string, exceptId?: string): MemoryEntry | undefined {
	return list.find((entry) => entry.id !== exceptId && entry.text === text);
}

/** `input` with defaults applied, trimmed and checked by the content scan. */
function newEntry(input: MemoryAdd): Pick<MemoryEntry, "target" | "type" | "text"> {
	const target: MemoryTarget = input.target ?? "memory";
	const type = input.type ?? "fact";
	const text = input.text.trim();
	const why = checkText(text, MEMORY_TEXT_MAX);
	if (why !== undefined) throw invalid("args", `memory: ${why}`);
	return { target, type, text };
}

/** A fresh entry, its id minted in v7 order. */
function mint(parts: Pick<MemoryEntry, "target" | "type" | "text">): MemoryEntry {
	return { ...parts, id: uuidv7(), createdAt: epochNow() };
}

/** A store's value before its first write. */
function emptyValue(): Static<typeof StoredMemory> {
	return { entries: [], pending: [], memoryLimit: DEFAULT_MEMORY_LIMIT, userLimit: DEFAULT_USER_LIMIT };
}

export default defineFacet((host, self) => {
	serveRequestTypes(self, [MemoryDraft]);
	thingServer(host, MemoryKind, {
		values: [MemoryValues, ReviewValues],
		implement: ({ thing, self }) => {
			const values = MemoryValues.at(self, thing);
			const review = ReviewValues.at(self, thing);
			/** Forgets the rejection of what was asked for again. */
			const forget = async (what: Pick<MemoryRejection, "kind" | "entry" | "text">, ctx: Ctx<PiRoamPrincipal>) => {
				if (!review.value.value.rejected.some((one) => isRejectionOf(one, what))) return;
				await review.update((current) => {
					current.rejected = current.rejected.filter((one) => !isRejectionOf(one, what));
					return current;
				}, ctx);
			};
			/** Applies `change` to its entry, which must still have the text it was proposed on. */
			const apply = async (change: MemoryChange, ctx: Ctx<PiRoamPrincipal>): Promise<MemoryEntry> => {
				let entry: MemoryEntry | undefined;
				await values.update((current) => {
					const found = current.entries.find((one) => one.id === change.entry);
					if (found === undefined)
						throw invalid("args", "memory: the entry this changes is gone; reject the change");
					if (found.text !== change.was) {
						throw invalid(
							"args",
							"memory: the entry changed since this was proposed; reject it and ask for a new one",
						);
					}
					if (change.kind === "remove") {
						entry = { ...found };
						current.entries = current.entries.filter((one) => one.id !== change.entry);
						return current;
					}
					const used = usedChars(current.entries, found.target) + change.text.length - found.text.length;
					const limit = limitFor(current, found.target);
					if (used > limit && change.text.length > found.text.length) {
						throw invalid(
							"args",
							`memory: approving this change passes the ${targetName(found.target)} budget (${used}/${limit} chars); remove or shorten entries first`,
						);
					}
					if (duplicateIn(current.entries, change.text, found.id)) {
						throw invalid("args", "memory: another entry already has this text");
					}
					const next: MemoryEntry = { ...found, text: change.text };
					entry = { ...next };
					current.entries = current.entries.map((one) => (one.id === next.id ? next : one));
					return current;
				}, ctx);
				return entry!;
			};
			/** Drops the changes proposed to `entry`, which is gone, or the change `entry` is itself. */
			const dropChanges = async (entry: string, ctx: Ctx<PiRoamPrincipal>) => {
				if (!review.value.value.changes.some((one) => one.entry === entry || one.id === entry)) return;
				await review.update((current) => {
					current.changes = current.changes.filter((one) => one.entry !== entry && one.id !== entry);
					return current;
				}, ctx);
			};
			return {
				changes: () => self.derive([review.value], ([{ changes }]) => changes),
				rejected: () => self.derive([review.value], ([{ rejected }]) => rejected),
				entries: () => self.derive([values.value], ([{ entries }]) => entries),
				pending: () => self.derive([values.value], ([{ pending }]) => pending),
				memoryLimit: () => self.derive([values.value], ([{ memoryLimit }]) => memoryLimit),
				userLimit: () => self.derive([values.value], ([{ userLimit }]) => userLimit),
				stage: async (input, ctx) => {
					const parts = newEntry(input);
					const what = { kind: "add", text: parts.text } as const;
					refuseRejected(review.value.value.rejected, what, input.again);
					let created: MemoryEntry | undefined;
					await values.update((current) => {
						if (duplicateIn(current.entries, parts.text) ?? duplicateIn(current.pending, parts.text)) {
							throw invalid("args", "memory: an identical entry already exists (list or search first)");
						}
						overBudget(current, parts.target, parts.text.length);
						created = mint(parts);
						current.pending = [...current.pending, created];
						return current;
					}, ctx);
					await forget(what, ctx);
					return created!;
				},
				add: async (input, ctx) => {
					const parts = newEntry(input);
					const what = { kind: "add", text: parts.text } as const;
					refuseRejected(review.value.value.rejected, what, input.again);
					let created: MemoryEntry | undefined;
					await values.update((current) => {
						if (duplicateIn(current.entries, parts.text) ?? duplicateIn(current.pending, parts.text)) {
							throw invalid("args", "memory: an identical entry already exists (list or search first)");
						}
						overBudget(current, parts.target, parts.text.length);
						created = mint(parts);
						current.entries = [...current.entries, created];
						return current;
					}, ctx);
					await forget(what, ctx);
					return created!;
				},
				propose: async ({ entry, text, again }, ctx) => {
					const next = text?.trim();
					const why = next === undefined ? undefined : checkText(next, MEMORY_TEXT_MAX);
					if (why !== undefined) throw invalid("args", `memory: ${why}`);
					const { entries, pending } = values.value.value;
					const draft = pending.find((one) => one.id === entry);
					if (draft !== undefined) {
						// Nobody approved a draft yet: it is altered as it waits, and its own ask shows it.
						let altered: MemoryEntry = { ...draft };
						await values.update((current) => {
							const at = current.pending.find((one) => one.id === entry);
							if (at === undefined) throw invalid("args", `memory: no entry ${entry}`);
							if (next === undefined) {
								current.pending = current.pending.filter((one) => one.id !== entry);
								return current;
							}
							if (duplicateIn(current.entries, next) ?? duplicateIn(current.pending, next, entry)) {
								throw invalid("args", "memory: another entry already has this text");
							}
							const delta = next.length - at.text.length;
							if (delta > 0) overBudget(current, at.target, delta);
							altered = { ...at, text: next };
							current.pending = current.pending.map((one) => (one.id === entry ? altered : one));
							return current;
						}, ctx);
						return { entry: { ...altered }, fresh: false };
					}
					const waiting = review.value.value.changes.find((one) => one.id === entry);
					const found = entries.find((one) => one.id === (waiting?.entry ?? entry));
					if (found === undefined) throw invalid("args", `memory: no entry ${entry}`);
					if (waiting !== undefined && next === undefined) {
						await review.update((current) => {
							current.changes = current.changes.filter((one) => one.id !== entry);
							return current;
						}, ctx);
						return { entry: { ...found }, fresh: false };
					}
					if (next !== undefined && duplicateIn(entries, next)) {
						throw invalid("args", "memory: an entry already has this text");
					}
					const kind = next === undefined ? ("remove" as const) : ("edit" as const);
					const what = { kind, entry: found.id, text: next ?? found.text };
					refuseRejected(review.value.value.rejected, what, again);
					let change: MemoryChange | undefined;
					let fresh = false;
					await review.update((current) => {
						if (waiting !== undefined && !current.changes.some((one) => one.id === entry)) {
							throw invalid("args", "memory: this change is no longer waiting; list the memories again");
						}
						const kept =
							current.changes.find((one) => one.id === entry && one.kind === "edit") ??
							current.changes.find(
								(one) =>
									one.entry === found.id &&
									one.kind === kind &&
									one.text === what.text &&
									one.was === found.text,
							);
						fresh = kept === undefined;
						change = {
							id: kept?.id ?? uuidv7(),
							entry: found.id,
							kind,
							target: found.target,
							type: found.type,
							was: found.text,
							text: what.text,
							createdAt: kept?.createdAt ?? epochNow(),
						};
						const made = change;
						current.changes = fresh
							? [...current.changes, made]
							: current.changes.map((one) => (one.id === made.id ? made : one));
						current.rejected = current.rejected.filter((one) => !isRejectionOf(one, what));
						return current;
					}, ctx);
					return { entry: { ...found, text: what.text }, change: { ...change! }, fresh };
				},
				approve: async ({ entry }, ctx) => {
					if (review.value.value.changes.some((one) => one.id === entry)) {
						// It leaves the list only once it is made: a server that stops in between still has it. Making it
						// twice does nothing, for the entry no longer has the text it was proposed on.
						if (approving.has(entry)) throw invalid("args", "memory: this change is being approved");
						approving.add(entry);
						try {
							let change: MemoryChange | undefined;
							await review.update((current) => {
								const found = current.changes.find((one) => one.id === entry);
								change = found === undefined ? undefined : { ...found };
								return current;
							}, ctx);
							if (change === undefined) throw invalid("args", "memory: this change is no longer waiting");
							const made = change;
							const applied = await apply(made, ctx);
							await review.update((current) => {
								current.changes = current.changes.flatMap((one) => {
									if (made.kind === "remove" && one.entry === made.entry) return [];
									if (one.id !== made.id) return [one];
									// Altered by an agent meanwhile: the new text was not what the person approved, so it waits on.
									return one.text === made.text ? [] : [{ ...one, was: applied.text }];
								});
								return current;
							}, ctx);
							return applied;
						} finally {
							approving.delete(entry);
						}
					}
					let approved: MemoryEntry | undefined;
					await values.update((current) => {
						const existing = current.entries.find((one) => one.id === entry);
						if (existing !== undefined) {
							approved = { ...existing };
							return current;
						}
						const draft = current.pending.find((one) => one.id === entry);
						if (draft === undefined) throw invalid("args", `memory: no pending draft ${entry}`);
						const used = usedChars(current.entries, draft.target) + draft.text.length;
						const limit = limitFor(current, draft.target);
						if (used > limit) {
							throw invalid(
								"args",
								`memory: approving this entry passes the ${targetName(draft.target)} budget (${used}/${limit} chars); remove or shorten entries first`,
							);
						}
						approved = { ...draft };
						current.pending = current.pending.filter((one) => one.id !== entry);
						current.entries = [...current.entries, draft];
						return current;
					}, ctx);
					return approved!;
				},
				reject: async ({ entry, reason }, ctx) => {
					if (approving.has(entry)) throw invalid("args", "memory: this change is being approved");
					let what: Pick<MemoryRejection, "kind" | "entry" | "text"> | undefined;
					await values.update((current) => {
						const draft = current.pending.find((one) => one.id === entry);
						if (draft !== undefined) {
							what = { kind: "add", text: draft.text };
							current.pending = current.pending.filter((one) => one.id !== entry);
						}
						return current;
					}, ctx);
					if (what === undefined && !review.value.value.changes.some((one) => one.id === entry)) return {};
					const why = reason?.trim();
					await review.update((current) => {
						const change = current.changes.find((one) => one.id === entry);
						if (change !== undefined) {
							what = { kind: change.kind, entry: change.entry, text: change.text };
							current.changes = current.changes.filter((one) => one.id !== entry);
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
				patch: async ({ entry, text }, ctx) => {
					const next = text.trim();
					let patched: MemoryEntry | undefined;
					await values.update((current) => {
						const active = current.entries.find((one) => one.id === entry);
						const index = active !== undefined ? current.entries.indexOf(active) : -1;
						const draft = active === undefined ? current.pending.find((one) => one.id === entry) : undefined;
						const found = active ?? draft;
						if (found === undefined) throw invalid("args", `memory: no entry ${entry}`);
						const why = checkText(next, MEMORY_TEXT_MAX);
						if (why !== undefined) throw invalid("args", `memory: ${why}`);
						if (duplicateIn(current.entries, next, entry) ?? duplicateIn(current.pending, next, entry)) {
							throw invalid("args", "memory: another entry already has this text");
						}
						const delta = next.length - found.text.length;
						if (delta > 0) overBudget(current, found.target, delta);
						const updated: MemoryEntry = { ...found, text: next };
						if (active !== undefined) {
							current.entries = current.entries.map((one, i) => (i === index ? updated : one));
						} else {
							current.pending = current.pending.map((one) => (one.id === entry ? updated : one));
						}
						patched = { ...updated };
						return current;
					}, ctx);
					return patched!;
				},
				remove: async ({ entry }, ctx) => {
					await values.update((current) => {
						if (current.entries.some((one) => one.id === entry)) {
							current.entries = current.entries.filter((one) => one.id !== entry);
						}
						if (current.pending.some((one) => one.id === entry)) {
							current.pending = current.pending.filter((one) => one.id !== entry);
						}
						return current;
					}, ctx);
					await dropChanges(entry, ctx);
					return {};
				},
				configure: async (change, ctx) => {
					let limits = { memoryLimit: DEFAULT_MEMORY_LIMIT, userLimit: DEFAULT_USER_LIMIT };
					await values.update((current) => {
						current.memoryLimit = change.memoryLimit ?? current.memoryLimit;
						current.userLimit = change.userLimit ?? current.userLimit;
						limits = { memoryLimit: current.memoryLimit, userLimit: current.userLimit };
						return current;
					}, ctx);
					return limits;
				},
			};
		},
		/** A new store starts with the default budgets. */
		making: async ({ thing }, ctx) => {
			await MemoryValues.start(thing, emptyValue(), ctx);
		},
	});

	/** Each memory tools thing's switches and approval mode. */
	const ToolsSettings = memoryPlugin.thingValue(MemoryToolsKind, "settings", {
		version: 1,
		schema: obj({ disabled: Disabled, approval: Approval }),
		empty: { disabled: [], approval: "review" },
	});

	thingServer(host, MemoryToolsKind, {
		values: [ToolsSettings],
		implement: ({ thing, self }) => {
			const settings = ToolsSettings.at(self, thing);
			return {
				disabled: () => self.derive([settings.value], ([{ disabled }]) => inKindOrder(disabled)),
				approval: () => self.derive([settings.value], ([{ approval }]) => approval),
				switchTool: async ({ tool, on }, ctx) => {
					let written: MemorySwitch[] = [];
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
