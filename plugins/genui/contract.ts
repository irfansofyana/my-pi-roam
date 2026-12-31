// The GenUI plugin's shared shapes: the form an agent asks with (a Pi Roam request, so its card, the Inbox and the
// permission checks are Pi Roam's), the chart it draws, and the switches of the two tools. Data only: every facet
// imports it.

import {
	arr,
	bool,
	invalid,
	nullable,
	num,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { genuiPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The direct tool that asks a person with a form. */
export const FORM_TOOL = "ask_form";

/** The direct tool that draws a chart in the chat. */
export const CHART_TOOL = "show_chart";

/** The tools' switches, in the order Settings shows them. */
export const GENUI_SWITCHES = [FORM_TOOL, CHART_TOOL] as const;

/** The agent tools kind: each tool switched on or off per place; seeded in Pi. */
export const GenuiToolsKind = genuiPlugin.thing("tools", toolSwitches(GENUI_SWITCHES, "GenUI"));

/** One option of a `choice` or `choices` field. */
export const FieldOption = obj({
	label: str({ min: 1, max: 120 }),
	/** What picking it means, in a line. */
	detail: opt(str({ max: 300 })),
	recommended: opt(bool()),
});

/** The kinds of field: one or several options, a short or a long text, a number, yes or no. */
export const FIELD_KINDS = ["choice", "choices", "text", "long_text", "number", "yes_no"] as const;

/** One field of a form. Its answer is keyed by `id`. */
export const FormField = obj({
	id: str({ min: 1, max: 40 }),
	label: str({ min: 1, max: 200 }),
	kind: oneOf(...FIELD_KINDS),
	/** A line under the label. */
	help: opt(str({ max: 400 })),
	/** `choice` and `choices` only. */
	options: opt(arr(FieldOption, { max: 12 })),
	/** Whether it may stay empty. */
	optional: opt(bool()),
});

/** One field of a form (see `FormField`). */
export type FormField = Static<typeof FormField>;

/** A form as the agent writes it. */
export const FormSpec = obj({
	title: str({ min: 1, max: 160 }),
	intro: opt(str({ max: 1_000 })),
	fields: arr(FormField, { min: 1, max: 12 }),
});

/** A form (see `FormSpec`). */
export type FormSpec = Static<typeof FormSpec>;

/** One field's answer: option labels for `choices`, an option's label for `choice`. */
export const FieldValue = union([str({ max: 8_000 }), num(), bool(), arr(str({ max: 120 }), { max: 12 })]);

/** One field's answer (see `FieldValue`). */
export type FieldValue = Static<typeof FieldValue>;

/** A sent form: each filled field's answer, and what the person added in their own words. */
export const FormAnswer = obj({
	values: arr(obj({ id: str({ max: 40 }), value: FieldValue }), { max: 12 }),
	note: opt(str({ max: 4_000 })),
});

/** A sent form (see `FormAnswer`). */
export type FormAnswer = Static<typeof FormAnswer>;

/** Whether `value` is an answer `field` takes. */
function fits(field: FormField, value: FieldValue): boolean {
	const labels = field.options?.map((option) => option.label) ?? [];
	switch (field.kind) {
		case "choice":
			return typeof value === "string" && labels.includes(value);
		case "choices":
			return Array.isArray(value) && value.length > 0 && value.every((each) => labels.includes(each));
		case "text":
		case "long_text":
			return typeof value === "string" && value.trim() !== "";
		case "number":
			return typeof value === "number" && Number.isFinite(value);
		case "yes_no":
			return typeof value === "boolean";
	}
}

/** The form's fields that still need an answer. */
export function missingFields({ fields }: FormSpec, { values }: FormAnswer): readonly FormField[] {
	return fields.filter((field) => field.optional !== true && !values.some(({ id }) => id === field.id));
}

/** The answers so far with the agent's own suggestions in the choices still open; `undefined` when it adds none. */
export function withRecommended(form: FormSpec, { values }: FormAnswer): FormAnswer["values"] | undefined {
	const added = form.fields.flatMap((field) => {
		const picks = (field.options ?? []).filter((option) => option.recommended === true).map(({ label }) => label);
		if (picks.length === 0 || values.some(({ id }) => id === field.id)) return [];
		return [{ id: field.id, value: field.kind === "choices" ? picks : picks[0]! }];
	});
	return added.length === 0 ? undefined : [...values, ...added];
}

/** Refuses an answer the form doesn't take: an unknown field, one twice, a value of another kind, one missing. */
export function checkAnswer(form: FormSpec, answer: FormAnswer): void {
	const seen = new Set<string>();
	for (const { id, value } of answer.values) {
		const field = form.fields.find((each) => each.id === id);
		if (field === undefined || seen.has(id)) throw invalid("args", `genui: the form takes no answer for ${id}`);
		if (!fits(field, value)) throw invalid("args", `genui: "${field.label}" doesn't take that answer`);
		seen.add(id);
	}
	const missing = missingFields(form, answer);
	if (missing.length > 0) throw invalid("args", `genui: "${missing[0]!.label}" needs an answer`);
}

/** Refuses a form a person couldn't answer: ids used twice, options missing or used twice. */
export function checkForm({ fields }: FormSpec): void {
	const ids = new Set(fields.map((field) => field.id));
	if (ids.size !== fields.length) throw invalid("args", "genui: every field needs an id of its own");
	for (const field of fields) {
		const labels = field.options?.map((option) => option.label) ?? [];
		if (field.kind === "choice" || field.kind === "choices") {
			if (labels.length < 2) throw invalid("args", `genui: "${field.label}" needs at least two options`);
			if (new Set(labels).size !== labels.length)
				throw invalid("args", `genui: "${field.label}" has the same option twice`);
		} else if (labels.length > 0) {
			throw invalid("args", `genui: "${field.label}" is a ${field.kind} field, which takes no options`);
		}
	}
}

/**
 * A form an agent asks (`ask_form`). The asking call is parked until it settles and gets the answer as its result
 * (`notice: false`), so nothing else is posted in the conversation.
 */
export const Form = genuiPlugin.request("form", {
	version: 1,
	input: FormSpec,
	answer: FormAnswer,
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("formTitle"),
	describe: ({ title }) => title,
	validateAnswer: checkAnswer,
	waiting: "Waiting for a person to fill in the form",
});

/** The most labels a chart may have. */
export const CHART_LABELS_MAX = 60;

/** The most bars' labels: past it the rows are too many to read in a chat. */
export const BAR_LABELS_MAX = 24;

/** A chart as the agent writes it: one value per label in every series, `null` where there is none. */
export const Chart = obj({
	type: oneOf("bar", "line"),
	title: str({ min: 1, max: 160 }),
	/** What the values are counted in ("ms", "%", "USD"). */
	unit: opt(str({ min: 1, max: 20 })),
	labels: arr(str({ min: 1, max: 80 }), { min: 1, max: CHART_LABELS_MAX }),
	series: arr(obj({ name: str({ min: 1, max: 60 }), values: arr(nullable(num()), { max: CHART_LABELS_MAX }) }), {
		min: 1,
		max: 6,
	}),
});

/** A chart (see `Chart`). */
export type Chart = Static<typeof Chart>;

/** Refuses a chart that can't be drawn as given, with what to change. */
export function checkChart({ type, labels, series }: Chart): void {
	for (const { name, values } of series) {
		if (values.length !== labels.length)
			throw invalid("args", `genui: "${name}" has ${values.length} values for ${labels.length} labels`);
	}
	if (new Set(series.map((each) => each.name)).size !== series.length)
		throw invalid("args", "genui: every series needs a name of its own");
	if (series.every(({ values }) => values.every((value) => value === null)))
		throw invalid("args", "genui: the chart has no values");
	if (type === "bar" && labels.length > BAR_LABELS_MAX)
		throw invalid("args", `genui: a bar chart takes at most ${BAR_LABELS_MAX} labels; group the rest or use a line`);
}
