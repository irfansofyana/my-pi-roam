// The LiteLLM plugin's pure logic: addresses, the API a model's name implies, the gateway's model list and facts,
// overrides, pi-ai definitions, and LiteLLM's cost headers and streamed cost.

import assert from "node:assert/strict";
import { it } from "node:test";
import { EMPTY_GATEWAY, FREE_COST, type GatewayConfig } from "../contract.ts";
import {
	apiForModel,
	applyOverride,
	baseUrlFor,
	checkedOverride,
	comparableId,
	disambiguateModelNames,
	effectiveModel,
	effectiveModels,
	headerFacts,
	isChatModel,
	normalizeBaseUrl,
	parseModelIds,
	parseModelInfo,
	piModelOf,
	resolveModel,
	streamCostOf,
	thinkingLevelsOf,
} from "../gateway.ts";

it("normalises a gateway's address", () => {
	assert.equal(normalizeBaseUrl("https://litellm.example.com/"), "https://litellm.example.com");
	assert.equal(normalizeBaseUrl("https://litellm.example.com/v1/"), "https://litellm.example.com");
	assert.equal(normalizeBaseUrl("litellm.example.com"), "https://litellm.example.com");
	assert.equal(normalizeBaseUrl("http://localhost:4000/v1?x=1#y"), "http://localhost:4000");
	assert.equal(normalizeBaseUrl("https://gw.example.com/litellm/v1"), "https://gw.example.com/litellm");
	assert.equal(normalizeBaseUrl("ftp://gw.example.com"), undefined);
	assert.equal(normalizeBaseUrl(""), undefined);
	assert.equal(normalizeBaseUrl("not a url"), undefined);
});

it("gives each API the address it appends its path to", () => {
	assert.equal(baseUrlFor("anthropic-messages", "https://gw.example.com"), "https://gw.example.com");
	assert.equal(baseUrlFor("openai-completions", "https://gw.example.com"), "https://gw.example.com/v1");
	assert.equal(baseUrlFor("openai-responses", "https://gw.example.com"), "https://gw.example.com/v1");
});

it("infers the API a model speaks from its name", () => {
	assert.equal(apiForModel("claude-sonnet-4-5"), "anthropic-messages");
	assert.equal(apiForModel("anthropic/claude-sonnet-4-5"), "anthropic-messages");
	assert.equal(apiForModel("my-claude-deployment"), "anthropic-messages");
	assert.equal(apiForModel("openai/gpt-4o"), "openai-completions");
	assert.equal(apiForModel("gpt-4o-mini"), "openai-completions");
	assert.equal(apiForModel("groq/llama-3.3-70b"), "openai-completions");
	assert.equal(apiForModel("anthropic-company/gpt-4o"), "anthropic-messages");
});

it("keeps chat models and leaves the rest out of the list", () => {
	assert.equal(isChatModel("claude-sonnet-4-5"), true);
	assert.equal(isChatModel("text-embedding-3-large"), false);
	assert.equal(isChatModel("openai/whisper-1"), false);
	assert.equal(isChatModel("gpt-image-1"), false);
	assert.equal(isChatModel("cohere/rerank-v3"), false);
	assert.equal(isChatModel("tiktoken/tts-1"), false);
});

it("parses the gateway's model list and facts", () => {
	const ids = parseModelIds({
		data: [
			{ id: "claude-sonnet-4-5" },
			{ id: "gpt-4o" },
			{ id: "claude-sonnet-4-5" },
			{ id: "text-embedding-3-small" },
			{ nope: true },
		],
	});
	assert.deepEqual(ids, ["claude-sonnet-4-5", "gpt-4o"]);
	assert.deepEqual(parseModelIds(undefined), []);

	const facts = parseModelInfo({
		data: [
			{
				model_name: "claude-sonnet-4-5",
				litellm_params: { model: "anthropic/claude-sonnet-4-5" },
				model_info: {
					input_cost_per_token: 0.000003,
					output_cost_per_token: 0.000015,
					cache_read_input_token_cost: 0.0000003,
					max_input_tokens: 200000,
					max_tokens: 64000,
					supports_vision: true,
				},
			},
			{ model_name: "gpt-4o", litellm_params: { model: "openai/gpt-4o" } },
		],
	});
	assert.equal(facts["claude-sonnet-4-5"]?.upstream, "anthropic/claude-sonnet-4-5");
	assert.deepEqual(facts["claude-sonnet-4-5"]?.cost, { input: 3, output: 15, cacheRead: 0.3 });
	assert.equal(facts["claude-sonnet-4-5"]?.contextWindow, 200000);
	assert.equal(facts["claude-sonnet-4-5"]?.maxTokens, 64000);
	assert.equal(facts["claude-sonnet-4-5"]?.vision, true);
	assert.equal(facts["gpt-4o"]?.upstream, "openai/gpt-4o");
	assert.deepEqual(parseModelInfo("nope"), {});
});

it("uses model ids as picker labels when catalog names would collide", () => {
	const models = [
		resolveModel("glm-5.3", {}, { name: "glm-5.3", contextWindow: 128_000 }),
		resolveModel("glm-5.3-preview", {}, { name: "glm-5.3", contextWindow: 128_000 }),
		resolveModel("glm-5.4", {}, { name: "glm-5.4", contextWindow: 128_000 }),
	];
	const result = disambiguateModelNames(models);
	assert.deepEqual(
		result.map((model) => model.name),
		["glm-5.3", "glm-5.3-preview", "glm-5.4"],
	);
	assert.notEqual(result[0], models[0]);
	assert.equal(result[2], models[2]);
});

it("resolves a model from facts, pi-ai's catalog and the defaults", () => {
	const fromFacts = resolveModel(
		"claude-sonnet-4-5",
		{ upstream: "anthropic/claude-sonnet-4-5", cost: { input: 1 }, maxTokens: 32000 },
		{
			name: "Claude Sonnet 4.5",
			reasoning: true,
			input: ["text", "image"],
			contextWindow: 200000,
			maxTokens: 64000,
			cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
		},
	);
	assert.equal(fromFacts.api, "anthropic-messages");
	assert.equal(fromFacts.name, "Claude Sonnet 4.5");
	assert.equal(fromFacts.reasoning, true);
	assert.equal(fromFacts.maxTokens, 32000);
	assert.equal(fromFacts.contextWindow, 200000);
	assert.deepEqual(fromFacts.cost, { input: 1, output: 15, cacheRead: 0.3, cacheWrite: 3.75 });

	const bare = resolveModel("mystery-model", {}, undefined);
	assert.equal(bare.api, "openai-completions");
	assert.equal(bare.name, "mystery-model");
	assert.equal(bare.reasoning, false);
	assert.deepEqual(bare.input, ["text"]);
	assert.equal(bare.contextWindow, 128_000);
	assert.equal(bare.maxTokens, 8_192);
	assert.deepEqual(bare.cost, FREE_COST);
});

it("applies overrides over the catalog and hides what a person hid", () => {
	const model = resolveModel("claude-sonnet-4-5", {}, undefined);
	const config: GatewayConfig = {
		...EMPTY_GATEWAY,
		baseUrl: "https://gw.example.com",
		catalog: [model, resolveModel("gpt-4o", {}, undefined)],
		overrides: {
			"claude-sonnet-4-5": { api: "openai-completions", cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
		},
	};
	const effective = applyOverride(model, config.overrides["claude-sonnet-4-5"]);
	assert.equal(effective.api, "openai-completions");
	assert.equal(effective.contextWindow, model.contextWindow);
	assert.equal(effectiveModel(config, "claude-sonnet-4-5")?.cost.input, 0);
	assert.equal(effectiveModels(config).length, 2);

	const hidden: GatewayConfig = { ...config, overrides: { ...config.overrides, "gpt-4o": { hidden: true } } };
	assert.equal(effectiveModel(hidden, "gpt-4o"), undefined);
	assert.deepEqual(
		effectiveModels(hidden).map((one) => one.id),
		["claude-sonnet-4-5"],
	);
});

it("disambiguates duplicate display labels after overrides", () => {
	const config: GatewayConfig = {
		...EMPTY_GATEWAY,
		catalog: [
			resolveModel("glm-5.3", {}, { name: "GLM 5.3" }),
			resolveModel("glm-5.3-preview", {}, { name: "GLM 5.3" }),
		],
	};
	assert.deepEqual(
		effectiveModels(config).map((model) => model.name),
		["glm-5.3", "glm-5.3-preview"],
	);
	assert.equal(effectiveModel(config, "glm-5.3")?.name, "glm-5.3");
});

it("makes a pi-ai definition at the address its API takes", () => {
	const model = resolveModel("claude-sonnet-4-5", {}, undefined);
	const definition = piModelOf(model, "https://gw.example.com", "litellm");
	assert.equal(definition.provider, "litellm");
	assert.equal(definition.api, "anthropic-messages");
	assert.equal(definition.baseUrl, "https://gw.example.com");
	const other = piModelOf(resolveModel("gpt-4o", {}, undefined), "https://gw.example.com", "litellm");
	assert.equal(other.baseUrl, "https://gw.example.com/v1");
});

it("reads LiteLLM's response headers and an in-stream cost", () => {
	const facts = headerFacts({
		"X-LiteLLM-Response-Cost": "0.000214",
		"X-LiteLLM-Response-Cost-Input": "0.0001",
		"X-LiteLLM-Call-Id": "abc-123",
		"X-LiteLLM-Model-Group": "claude-sonnet-4-5",
		"X-LiteLLM-Key-Spend": "12.847",
		"Content-Type": "application/json",
	});
	assert.equal(facts.cost, 0.000214);
	assert.equal(facts.costInput, 0.0001);
	assert.equal(facts.callId, "abc-123");
	assert.equal(facts.modelGroup, "claude-sonnet-4-5");
	assert.equal(facts.keySpend, 12.847);
	assert.deepEqual(headerFacts({ "X-LiteLLM-Response-Cost": "not a number" }), {});
	assert.deepEqual(headerFacts(undefined), {});

	assert.equal(streamCostOf({ usage: { response_cost: 0.001 } }), 0.001);
	assert.equal(streamCostOf({ type: "message_delta", usage: { cost: 0.002 } }), 0.002);
	assert.equal(streamCostOf({ chunk: { usage: { cost: 0.003 } } }), 0.003);
	assert.equal(streamCostOf({ response: { usage: { response_cost: 0.004 } } }), 0.004);
	assert.equal(streamCostOf({ usage: { response_cost: -1 } }), undefined);
	assert.equal(streamCostOf({ usage: { input_tokens: 3 } }), undefined);
	assert.equal(streamCostOf("nope"), undefined);
});

it("checks an override's numbers and compares model ids", () => {
	assert.notEqual(checkedOverride({ api: "anthropic-messages" }), undefined);
	assert.equal(checkedOverride({ contextWindow: 0 }), undefined);
	assert.equal(checkedOverride({ cost: { input: -1, output: 0, cacheRead: 0, cacheWrite: 0 } }), undefined);
	assert.equal(comparableId("anthropic/claude-sonnet-4-5-20250929"), comparableId("claude-sonnet-4-5"));
	assert.equal(comparableId("gpt-4o"), comparableId("GPT4o"));
	for (const id of [
		"bedrock/eu.anthropic.claude-sonnet-4-5-20250929-v1:0",
		"vertex_ai/claude-sonnet-4-5@20250929",
		"team-claude-sonnet-4.5",
	])
		assert.equal(comparableId(id), comparableId("claude-sonnet-4-5"));
	assert.notEqual(comparableId("deepseek-v3"), comparableId("deepseek"));
});

it("reads the thinking levels a gateway tells of", () => {
	assert.equal(thinkingLevelsOf({ supports_reasoning: true }), undefined);
	assert.deepEqual(
		thinkingLevelsOf({ supports_xhigh_reasoning_effort: true, supports_minimal_reasoning_effort: false }),
		{
			xhigh: "xhigh",
			minimal: null,
		},
	);
	assert.deepEqual(
		thinkingLevelsOf({ reasoning_effort_levels: ["low", "max"], supports_high_reasoning_effort: true }),
		{
			off: null,
			minimal: null,
			low: "low",
			medium: null,
			high: null,
			xhigh: null,
			max: "max",
		},
	);
});
