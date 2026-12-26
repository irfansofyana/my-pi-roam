// The `update_todos` call's card in the transcript: its words on a run's line and in the steps view, the run's
// summary part, and no raw arguments code (the todo list itself is the card in the chat).

import type { CardCall, Label, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";

/** The steps' counts from a call's arguments, or `undefined` when they don't parse (cut arguments). */
function countsOf(call: CardCall): { readonly done: number; readonly total: number } | undefined {
	if (call.args.kind !== "object") return undefined;
	const steps = call.args.value.steps;
	if (!Array.isArray(steps)) return undefined;
	let done = 0;
	for (const step of steps) {
		if (step === null || typeof step !== "object" || Array.isArray(step)) continue;
		if ((step as { readonly status?: unknown }).status === "completed") done++;
	}
	return { done, total: steps.length };
}

/** The tool's card: "Updated the todos (2/5 completed)" and its words in the run's summary. */
export const UPDATE_TODOS_CARD: ToolCard = {
	describe: (call): Label => {
		const counts = countsOf(call);
		if (counts === undefined) return { kind: "edit", verb: messages.message("cardUpdatedGeneric") };
		if (counts.total === 0) return { kind: "edit", verb: messages.message("cardCleared") };
		return { kind: "edit", verb: messages.message("cardUpdated", counts.done, counts.total) };
	},
	running: (): Label => ({ kind: "edit", verb: messages.message("cardUpdating") }),
	description: (call) => {
		const counts = countsOf(call);
		return counts === undefined || counts.total === 0
			? undefined
			: messages.message("cardDescription", counts.done, counts.total);
	},
	summary: (count, place) => ({
		message: messages.message(place === "first" ? "cardSummaryFirst" : "cardSummaryLater", count),
		count,
	}),
	input: () => null,
};
