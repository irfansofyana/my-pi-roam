// The search and the groups over a gateway's models: words in any order, however a name is separated.

import assert from "node:assert/strict";
import { it } from "node:test";
import { FREE_COST } from "../contract.ts";
import { inGroup, matchesQuery } from "../model-filter.ts";
import type { ModelView } from "../own.ts";

function model(id: string, more: Partial<ModelView> = {}): ModelView {
	return {
		id,
		name: id,
		api: "openai-completions",
		inferred: "openai-completions",
		reasoning: false,
		levels: ["off", "low"],
		adaptiveThinking: false,
		images: false,
		contextWindow: 128_000,
		maxTokens: 8_192,
		cost: FREE_COST,
		costTiers: [],
		tools: true,
		responses: false,
		retires: "",
		hidden: false,
		overridden: false,
		override: null,
		...more,
	};
}

const MODELS = [
	model("claude-sonnet-4-5", { api: "anthropic-messages", reasoning: true }),
	model("gemini/gemini-2.5-pro", { name: "Fast one", overridden: true }),
	model("gpt-4o", { hidden: true, overridden: true }),
];
const found = (query: string) => MODELS.filter((each) => matchesQuery(each, query)).map((each) => each.id);

it("finds a model by the words of its name, id or API, in any order and case", () => {
	assert.equal(found("  ").length, 3);
	assert.deepEqual(found("sonnet 4.5"), ["claude-sonnet-4-5"]);
	assert.deepEqual(found("4-5 CLAUDE"), ["claude-sonnet-4-5"]);
	assert.deepEqual(found("gpt4o"), ["gpt-4o"]);
	assert.deepEqual(found("fast"), ["gemini/gemini-2.5-pro"]);
	assert.deepEqual(found("gemini/"), ["gemini/gemini-2.5-pro"]);
	assert.deepEqual(found("anthropic"), ["claude-sonnet-4-5"]);
	assert.deepEqual(found("sonnet gpt"), []);
	assert.deepEqual(found("."), ["gemini/gemini-2.5-pro"], "a mark alone is looked for as it is");
});

it("narrows to the models that think, were changed, or are hidden", () => {
	const ids = (group: Parameters<typeof inGroup>[1]) =>
		MODELS.filter((each) => inGroup(each, group)).map((each) => each.id);
	assert.equal(ids("all").length, 3);
	assert.deepEqual(ids("thinking"), ["claude-sonnet-4-5"]);
	assert.deepEqual(ids("customized"), ["gemini/gemini-2.5-pro", "gpt-4o"]);
	assert.deepEqual(ids("hidden"), ["gpt-4o"]);
});
