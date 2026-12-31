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

/** What LiteLLM says of one model behind the name `model`. */
const factsOf = (model: string, model_info: Record<string, unknown>) =>
	parseModelInfo({ data: [{ model_name: "it", litellm_params: { model }, model_info }] }).it!;

it("takes the output limit and the prices for long requests from what LiteLLM says", () => {
	const facts = factsOf("openai/gpt-5.4", {
		mode: "chat",
		max_tokens: 1_050_000,
		max_output_tokens: 128_000,
		input_cost_per_token: 0.0000025,
		output_cost_per_token: 0.000015,
		cache_read_input_token_cost: 0.00000025,
		input_cost_per_token_above_272k_tokens: 0.000005,
		output_cost_per_token_above_272k_tokens: 0.0000225,
		input_cost_per_token_above_272k_tokens_flex: 0.0000025,
	});
	assert.equal(facts.maxTokens, 128_000);
	const tier = { inputTokensAbove: 272_000, input: 5, output: 22.5, cacheRead: 0.25, cacheWrite: 0 };
	assert.deepEqual(facts.costTiers, [{ inputTokensAbove: 272_000, input: 5, output: 22.5 }]);
	const model = resolveModel("it", facts, undefined);
	assert.deepEqual(piModelOf(model, "https://gw.example.com", "litellm").cost.tiers, [tier]);
	// A person's own price is for every request.
	assert.equal(applyOverride(model, { cost: FREE_COST }).costTiers, undefined);

	const ranges = factsOf("dashscope/qwen-flash", {
		input_cost_per_token: 0.00000005,
		tiered_pricing: [
			{ range: [0, 256_000], input_cost_per_token: 0.00000005 },
			{ range: [256_000, 1_000_000], input_cost_per_token: 0.00000025, output_cost_per_token: 0.000002 },
		],
	});
	assert.deepEqual(ranges.costTiers, [{ inputTokensAbove: 256_000, input: 0.25, output: 2 }]);
});

it("gives a price that a long request's tier leaves out the model's own, the catalog's too", () => {
	const facts = factsOf("anthropic/claude-sonnet-4-5", {
		input_cost_per_token_above_200k_tokens: 0.000006,
		output_cost_per_token_above_200k_tokens: 0.0000225,
	});
	const match = { cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } };
	assert.deepEqual(resolveModel("sonnet", facts, match).costTiers, [
		{ inputTokensAbove: 200_000, input: 6, output: 22.5, cacheRead: 0.3, cacheWrite: 3.75 },
	]);
	// A price of zero that the gateway gives stays.
	const free = factsOf("anthropic/claude-sonnet-4-5", {
		input_cost_per_token_above_200k_tokens: 0.000006,
		cache_read_input_token_cost_above_200k_tokens: 0,
	});
	assert.equal(resolveModel("sonnet", free, match).costTiers?.[0]?.cacheRead, 0);
});

it("keeps the catalog's prices for long requests only beside the catalog's own price", () => {
	const costTiers = [{ inputTokensAbove: 200_000, input: 4, output: 12, cacheRead: 1, cacheWrite: 0 }];
	const match = { cost: { input: 2, output: 6, cacheRead: 0.5, cacheWrite: 0 }, costTiers };
	assert.deepEqual(resolveModel("grok", {}, match).costTiers, costTiers);
	assert.equal(resolveModel("grok", { cost: { input: 3 } }, match).costTiers, undefined);
});

it("lists what a session can use by LiteLLM's mode, and by name when it says none", () => {
	const rows = ["house-embedder", "sora-chat", "gpt-audio", "text-embedding-3", "plain"].map((id) => ({ id }));
	const facts = {
		"house-embedder": { mode: "image_generation" },
		"sora-chat": { mode: "chat" },
		"gpt-audio": { mode: "chat", audioOutput: true },
	};
	assert.deepEqual(parseModelIds({ data: rows }, facts), ["sora-chat", "plain"]);
});

it("uses the Responses API for a model served nowhere else", () => {
	assert.equal(resolveModel("gpt-5-pro", { mode: "responses" }, undefined).api, "openai-responses");
	const only = factsOf("azure/codex-mini", { supported_endpoints: ["/v1/responses"] });
	assert.equal(resolveModel("codex", only, undefined).api, "openai-responses");
	const both = factsOf("openai/gpt-5.4", { supported_endpoints: ["/v1/chat/completions", "/v1/responses"] });
	const model = resolveModel("gpt-5.4", both, undefined);
	assert.equal(model.api, "openai-completions");
	assert.equal(model.responses, true);
});

it("tells Pi what a model needs done differently on the API it speaks", () => {
	const claude = resolveModel(
		"team-smart",
		factsOf("bedrock/eu.anthropic.claude-opus-4-7", {
			supports_adaptive_thinking: true,
			supports_sampling_params: false,
			thinking_always_on: true,
		}),
		{ promptCache: { short: 300, long: 3600 }, inputLimits: { maxRequestBytes: 1_000 } },
	);
	const definition = piModelOf(claude, "https://gw.example.com", "litellm");
	assert.deepEqual(definition.compat, { forceAdaptiveThinking: true, supportsTemperature: false });
	assert.deepEqual(definition.promptCache, { short: 300, long: 3600 });
	assert.deepEqual(definition.inputLimits, { maxRequestBytes: 1_000 });
	assert.equal(definition.thinkingLevelMap?.off, null);
	const chat = piModelOf(applyOverride(claude, { api: "openai-completions" }), "https://gw.example.com", "litellm");
	assert.deepEqual(chat.compat, { cacheControlFormat: "anthropic" });

	const old = resolveModel(
		"codestral",
		{ maxCompletionTokens: false, streamOptions: false, promptCaching: false },
		{ keepsReasoning: true, promptCache: { short: 300 } },
	);
	assert.deepEqual(piModelOf(old, "https://gw.example.com", "litellm").compat, {
		maxTokensField: "max_tokens",
		supportsUsageInStreaming: false,
		requiresReasoningContentOnAssistantMessages: true,
	});
	assert.equal(old.promptCache, undefined);
	// A Claude that Pi's catalog doesn't have.
	const cached = { supports_prompt_caching: true, cache_creation_input_token_cost_above_1hr: 0.000006 };
	const unlisted = resolveModel("fast", factsOf("anthropic/claude-sonnet-4-5", cached), undefined);
	assert.deepEqual(unlisted.promptCache, { short: 300, long: 3_600 });
	assert.equal(resolveModel("gpt", factsOf("openai/gpt-9", cached), undefined).promptCache, undefined);
});

it("offers the levels a person picked, each with the effort the model has for it", () => {
	const model = resolveModel("house", { thinkingLevels: { high: "HIGH", low: null } }, undefined);
	assert.deepEqual(applyOverride(model, { levels: ["off", "low", "high", "max"] }).thinkingLevels, {
		minimal: null,
		low: "low",
		medium: null,
		high: "HIGH",
		xhigh: null,
		max: "max",
	});
	assert.equal(applyOverride(model, { levels: ["high"] }).thinkingLevels?.off, null);
	assert.deepEqual(applyOverride(model, { images: true }).input, ["text", "image"]);
});

it("refuses JSON settings that would break a request or give the key away", () => {
	assert.ok(checkedOverride({ fields: { temperature: 0.2, metadata: { tags: ["pi"] } } }));
	assert.equal(checkedOverride({ fields: { messages: [] } }), undefined);
	assert.ok(checkedOverride({ headers: { "x-litellm-tags": "pi" } }));
	assert.equal(checkedOverride({ headers: { Authorization: "Bearer sk" } }), undefined);
	assert.equal(checkedOverride({ headers: { "x-a": "one\r\nx-b: two" } }), undefined);
	assert.ok(checkedOverride({ compat: { maxTokensField: "max_tokens" } }));
	assert.equal(checkedOverride({ compat: { maxTokensField: "tokens" } }), undefined);
	assert.equal(checkedOverride({ compat: { supportsNothing: true } }), undefined);
	assert.ok(checkedOverride({ levels: ["off", "low"] }));
	assert.equal(checkedOverride({ levels: ["off"] }), undefined);
	assert.equal(checkedOverride({ levels: ["huge"] }), undefined);
});
