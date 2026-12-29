// The memory plugin on the server: the memory store kind (`memory.memory`) over one value per thing kept by the
// base (`MemoryValues`: entries, pending drafts and budgets), and the memory tools kind (`memory.tools`) over its
// switches and approval mode (`MemoryToolsSettings`). The things layer makes, moves and retires things; the base
// keeps the values in the Pi's store.

import { arr, defineFacet, epochNow, invalid, obj, type Static, uuidv7 } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	Approval,
	DEFAULT_MEMORY_LIMIT,
	DEFAULT_USER_LIMIT,
	Disabled,
	MEMORY_SWITCHES,
	MEMORY_TEXT_MAX,
	type MemoryAdd,
	MemoryDraft,
	type MemoryEntry,
	MemoryEntry as MemoryEntrySchema,
	MemoryKind,
	MemoryLimit,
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
		values: [MemoryValues],
		implement: ({ thing, self }) => {
			const values = MemoryValues.at(self, thing);
			return {
				entries: () => self.derive([values.value], ([{ entries }]) => entries),
				pending: () => self.derive([values.value], ([{ pending }]) => pending),
				memoryLimit: () => self.derive([values.value], ([{ memoryLimit }]) => memoryLimit),
				userLimit: () => self.derive([values.value], ([{ userLimit }]) => userLimit),
				stage: async (input, ctx) => {
					const parts = newEntry(input);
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
					return created!;
				},
				add: async (input, ctx) => {
					const parts = newEntry(input);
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
					return created!;
				},
				approve: async ({ entry }, ctx) => {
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
				reject: async ({ entry }, ctx) => {
					await values.update((current) => {
						if (current.pending.some((one) => one.id === entry)) {
							current.pending = current.pending.filter((one) => one.id !== entry);
						}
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
