// The GenUI plugin on a session's worker: two direct tools. `ask_form` raises the form as a request of the agents' and
// parks its call until a person answered or skipped it: the answer is the call's result, also after a restart
// meanwhile. `show_chart` checks a chart; its card draws it. A place can switch either off in Agent tools.

import {
	type Context,
	type Ctx,
	defineFacet,
	forbidden,
	type JsonValue,
	type PiRoamPrincipal,
	type RequestId,
	SessionRequestWrites,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord, RequestSettled, type RequestSettledValue, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	defineTool,
	inEffectAt,
	type SessionObjects,
	switchesTools,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	CHART_TOOL,
	Chart,
	checkChart,
	checkForm,
	FORM_TOOL,
	Form,
	type FormAnswer,
	FormSpec,
	GENUI_SWITCHES,
	GenuiToolsKind,
} from "./contract.ts";

/** What the prompt says of each tool: when it fits, and what of Pi Roam's own does better. */
const GUIDES: Readonly<Record<(typeof GENUI_SWITCHES)[number], string>> = {
	[FORM_TOOL]:
		`\`${FORM_TOOL}\` asks the person for two or more things at once, in one card, and returns their answers. For a ` +
		"single question use Pi Roam's `ask` tool. Ask only what you can't find out yourself, and mark the option you " +
		"would pick as `recommended`.",
	[CHART_TOOL]:
		`\`${CHART_TOOL}\` draws a bar or line chart in the chat, for numbers read once while you answer. For a dashboard, ` +
		"or a chart people keep, change or use together, make an HTML widget.",
};

/** What the agent is told when a person filled the form in: one line per answer, by the field's label. */
export function answerText(form: FormSpec, answer: FormAnswer): string {
	const lines = form.fields.map((field) => {
		const value = answer.values.find(({ id }) => id === field.id)?.value;
		if (value === undefined) return `- ${field.label} (${field.id}): left empty`;
		const said =
			typeof value === "boolean" ? (value ? "yes" : "no") : Array.isArray(value) ? value.join("; ") : value;
		return `- ${field.label} (${field.id}): ${said}`;
	});
	const note = answer.note?.trim();
	return ["The person sent the form:", ...lines, ...(note ? [`They added: ${note}`] : [])].join("\n");
}

/** What the agent is told of a settled form. */
function settledText(form: FormSpec, { status, result }: RequestSettledValue): string {
	if (status === "resolved") return answerText(form, result as unknown as FormAnswer);
	if (status === "declined")
		return "The person skipped the form. Go on with your best judgement, or ask in plain words if you can't.";
	return "The form closed without an answer.";
}

/** A tool result of plain text. */
const said = (text: string) => ({ output: [{ type: "text" as const, text }] });

/** Refuses a call of `tool` where a place switched it off since it was offered. */
async function checkSwitch(
	{ here }: SessionObjects,
	tool: (typeof GENUI_SWITCHES)[number],
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const held = withTicks(await inEffectAt(here, undefined, GenuiToolsKind, ctx), "use");
	if (held === undefined || held.disabled.value.includes(tool)) throw forbidden(`${tool} is switched off here`);
}

/** Takes the form back when its call is stopped: no one is asked any more. One that can't be stays open. */
async function withdraw(request: RequestId, context: Context): Promise<void> {
	try {
		await chord(async (ctx) => {
			if (ctx.principal?.kind !== "worker") return;
			const writes = await ctx.get(SessionRequestWrites, { session: ctx.principal.session });
			await writes.withdraw({ request }, ctx);
		}, context);
	} catch {
		// Answered meanwhile, or the server is away: nothing is waiting for it either way.
	}
}

/** The form a parked call waits on, from what it parked with; none on a fresh call. */
function askedIn(checkpoint: JsonValue | undefined): RequestId | undefined {
	return (checkpoint as { readonly request?: RequestId } | undefined)?.request;
}

/** `ask_form`: see the file's head. */
function formTool(objects: SessionObjects) {
	return defineTool({
		name: FORM_TOOL,
		description:
			"Asks the person with a form in the chat and returns what they filled in; the call waits until they send or " +
			"skip it. `fields`: 1 to 12, each `{ id, label, kind, help?, options?, optional? }`, `kind` one of `choice` (one " +
			"of `options`), `choices` (several), `text`, `long_text`, `number`, `yes_no`; `options` are `{ label, detail?, " +
			"recommended? }`. Write it in the person's language. Never ask for a password, key or other secret.",
		parameters: FormSpec,
		direct: true,
		execute: async (form, api, context) => {
			const asked = askedIn(api.checkpoint);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked, context);
				if (settled?.kind === "value") return said(settledText(form, settled.value));
			} else {
				checkForm(form);
				await chord((ctx) => checkSwitch(objects, FORM_TOOL, ctx), context);
			}
			// The same call raises the same request again, so a run repeated after a restart asks once.
			const { request, status } = await raiseAsAgents(
				Form,
				{ input: form, why: form.intro ?? "The agent needs this to go on." },
				context,
			);
			// Closed with no wake to come (its session was archived while it waited).
			if (status !== "open" && status !== "resolved") return said(settledText(form, { status }));
			return { kind: "sleep", checkpoint: { request }, signals: [RequestSettled.key(request)] };
		},
		cancel: async (_form, api, context) => {
			const asked = askedIn(api.checkpoint);
			if (asked !== undefined) await withdraw(asked, context);
		},
	});
}

/** `show_chart`: checks the chart and keeps it as the call's details, which its card draws. */
function chartTool(objects: SessionObjects) {
	return defineTool({
		name: CHART_TOOL,
		description:
			"Draws a chart in the chat, as this call's card. `type`: `bar` to compare amounts (at most 24 labels, sorted as " +
			"you give them) or `line` for change over time. `labels`: the bars' names or the points in time; `series`: 1 to " +
			"6 of `{ name, values }`, one value per label, `null` where there is none; `unit`: what the values are in. All " +
			"series share one axis: draw measures of different units as separate charts. Use numbers you have, never made-up " +
			"ones. The person sees the chart: don't repeat its values in your answer.",
		parameters: Chart,
		direct: true,
		replay: "safe",
		execute: async (chart, _api, context) => {
			checkChart(chart);
			await chord((ctx) => checkSwitch(objects, CHART_TOOL, ctx), context);
			return { ...said("Drew the chart in the chat."), details: { chart } };
		},
	});
}

export default defineFacet((_host, self) => {
	switchesTools(self, GenuiToolsKind, {
		description: "GenUI: forms and charts in the chat.",
		instructions:
			`The tools here read and switch GenUI's settings; ask with the direct tool \`${FORM_TOOL}\` and draw with ` +
			`\`${CHART_TOOL}\`.`,
		names: GENUI_SWITCHES,
		seed: "GenUI",
	});
	thingHarness(self, GenuiToolsKind, (things, objects) => {
		const nearest = things.at(-1);
		const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
		if (use === undefined) return {};
		const again = againWhen([use.disabled], (disabled) => [...disabled].sort().join(" "));
		const on = GENUI_SWITCHES.filter((tool) => !use.disabled.value.includes(tool));
		if (on.length === 0) return { again };
		return {
			prompt: [{ key: "genui", render: () => on.map((tool) => GUIDES[tool]).join("\n") }],
			tools: on.map((tool) => (tool === FORM_TOOL ? formTool(objects) : chartTool(objects))),
			again,
		};
	});
});
