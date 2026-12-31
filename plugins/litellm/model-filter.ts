// Which of a gateway's models its Settings list shows: a search over their names and one of a few groups. Words only, no
// page, so it is tested by itself.

import type { LitellmApi } from "./contract.ts";
import type { ModelView } from "./own.ts";

/** The groups the list can be narrowed to. */
export const MODEL_GROUPS = ["all", "thinking", "customized", "hidden"] as const;

/** One of the groups (see `MODEL_GROUPS`). */
export type ModelGroup = (typeof MODEL_GROUPS)[number];

/** Each API as people read it. */
export const API_NAMES: Record<LitellmApi, string> = {
	"openai-completions": "OpenAI chat",
	"anthropic-messages": "Anthropic",
	"openai-responses": "OpenAI responses",
};

/** `text` without what separates a model's words, so "sonnet 4.5" finds "claude-sonnet-4-5". */
const squashed = (text: string) => text.replace(/[\s\-_./:@]+/g, "");

/** Whether every word of `query` is somewhere in the model's name, id or API. */
export function matchesQuery(model: ModelView, query: string): boolean {
	const text = `${model.name} ${model.id} ${model.api} ${API_NAMES[model.api]}`.toLowerCase();
	const joined = squashed(text);
	return query
		.toLowerCase()
		.split(/\s+/)
		.filter((word) => word !== "")
		.every((word) => text.includes(word) || (squashed(word) !== "" && joined.includes(squashed(word))));
}

/** Whether the model is in `group`. */
export function inGroup(model: ModelView, group: ModelGroup): boolean {
	if (group === "thinking") return model.reasoning;
	if (group === "customized") return model.overridden;
	if (group === "hidden") return model.hidden;
	return true;
}
