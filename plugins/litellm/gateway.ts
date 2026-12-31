// The LiteLLM plugin's pure logic: addresses, which API a model speaks, the gateway's model list and facts, cost
// headers, and a model's effective definition from the catalog and a person's override. No I/O here: the server calls
// these and the tests pin them.

import { checkValue, type JsonValue, ProviderCompatSchema } from "@earendil-works/pi-roam/v1";
import {
	type CatalogModel,
	type CostTier,
	FREE_COST,
	type GatewayConfig,
	type LitellmApi,
	type ModelCost,
	type ModelOverride,
} from "./contract.ts";

/** How much of a model's price a person may set, per million tokens (a guard on the numbers Settings sends). */
export const MAX_PRICE = 1_000_000;

/** The longest address Settings accepts. */
export const MAX_BASE_URL = 2_000;

/** The most models one refresh keeps. */
export const MAX_MODELS = 5_000;

/** The most an API key may be, in characters. */
export const MAX_KEY_CHARS = 4_096;

/** The biggest context window or output a model may be set to. */
export const MAX_TOKENS = 100_000_000;

/**
 * `input` as a gateway's address: trimmed, `https://` added when no scheme is given, its query and hash dropped, no
 * trailing slash and no trailing `/v1` (the APIs add their own path). `undefined`: not an http(s) address with a host.
 */
export function normalizeBaseUrl(input: string): string | undefined {
	let text = input.trim();
	if (text === "" || text.length > MAX_BASE_URL) return undefined;
	if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
	let url: URL;
	try {
		url = new URL(text);
	} catch {
		return undefined;
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
	if (url.hostname === "") return undefined;
	let path = url.pathname.replace(/\/+$/, "");
	path = path.replace(/\/v1$/i, "").replace(/\/+$/, "");
	return url.origin + path;
}

/** The address model API `api` calls at gateway `origin` (a normalised address, see `normalizeBaseUrl`). */
export function baseUrlFor(api: LitellmApi, origin: string): string {
	// Anthropic's SDK appends /v1/messages itself; OpenAI's clients append /chat/completions or /responses under /v1.
	return api === "anthropic-messages" ? origin : `${origin}/v1`;
}

/**
 * Which API model `id` speaks, from its name: an `anthropic/...` or `claude...` model speaks `anthropic-messages`
 * (LiteLLM serves that format at /v1/messages, native for Claude); anything else speaks `openai-completions` (LiteLLM
 * normalises every provider onto /v1/chat/completions).
 */
export function apiForModel(id: string): LitellmApi {
	const segments = id
		.toLowerCase()
		.split("/")
		.filter((part) => part !== "");
	const name = segments[segments.length - 1] ?? "";
	const prefixes = segments.slice(0, -1);
	if (prefixes.some((part) => part.includes("anthropic") || part.includes("claude"))) return "anthropic-messages";
	if (name.startsWith("claude") || name.includes("claude")) return "anthropic-messages";
	return "openai-completions";
}

/** The last segment of a model name (`anthropic/claude-sonnet-4-5` -> `claude-sonnet-4-5`). */
export function bareModelName(id: string): string {
	const parts = id.split("/");
	return parts[parts.length - 1] ?? id;
}

/** Whether `id` looks like a chat model a Pi session can use (embeddings, speech, images and the like are left out). */
export function isChatModel(id: string): boolean {
	const lower = id.toLowerCase();
	const name = bareModelName(lower);
	const nonChat = [
		"embed",
		"embedding",
		"embeddings",
		"tts",
		"whisper",
		"transcribe",
		"transcription",
		"rerank",
		"moderation",
		"dall-e",
		"dalle",
		"imagen",
		"speech",
		"realtime",
		"audio",
		"voice",
		"sora",
		"veo",
	];
	if (nonChat.some((word) => name.includes(word) || lower.startsWith(`${word}/`) || lower.includes(`/${word}-`)))
		return false;
	// Image generation models named plain (gpt-image-1, stable-diffusion, flux).
	if (/(^|[-_/])(image|images)([-_/]|$)/.test(lower)) return false;
	return true;
}

/** What LiteLLM calls the models a session can talk to; the rest make images, speech, embeddings and so on. */
const CHAT_MODES: readonly string[] = ["chat", "responses"];

/** Whether a session can use model `id`: as LiteLLM's `mode` says, or by its name when it says none. */
export function isUsable(id: string, facts: ModelFacts | undefined): boolean {
	if (facts?.mode === undefined) return isChatModel(id);
	// A speech model is in "chat" mode too, and refuses a request without audio.
	return CHAT_MODES.includes(facts.mode) && (facts.audioOutput !== true || isChatModel(id));
}

/**
 * The model ids a gateway's `GET /v1/models` answer lists (its `data` rows' `id`s), in order, the ones a session can use
 * kept, by what `/model/info` says of them (`facts`).
 */
export function parseModelIds(payload: unknown, facts: Readonly<Record<string, ModelFacts>> = {}): string[] {
	const list = Array.isArray(payload)
		? payload
		: payload !== null && typeof payload === "object" && Array.isArray((payload as { data?: unknown }).data)
			? (payload as { data: unknown[] }).data
			: [];
	const seen = new Set<string>();
	const ids: string[] = [];
	for (const row of list) {
		const id = row !== null && typeof row === "object" ? (row as { id?: unknown }).id : undefined;
		if (typeof id !== "string" || id === "" || seen.has(id)) continue;
		seen.add(id);
		if (isUsable(id, facts[id])) ids.push(id);
		if (ids.length >= MAX_MODELS) break;
	}
	return ids;
}

/** Pi's thinking levels by the name LiteLLM has for each, weakest first. */
const LEVEL_OF_EFFORT: Record<string, string> = {
	none: "off",
	minimal: "minimal",
	low: "low",
	medium: "medium",
	high: "high",
	xhigh: "xhigh",
	max: "max",
};

/** By Pi's thinking level, the effort a model takes for it; null: the model does not take that level. */
export type ThinkingLevels = Readonly<Record<string, string | null>>;

/**
 * The thinking levels a gateway's `model_info` tells of: the ones `reasoning_effort_levels` lists and no others, or
 * else what each `supports_<effort>_reasoning_effort` flag says of its own. `undefined`: it tells of none.
 */
export function thinkingLevelsOf(info: Readonly<Record<string, unknown>>): ThinkingLevels | undefined {
	const listed = info.reasoning_effort_levels;
	const levels: Record<string, string | null> = {};
	for (const [effort, level] of Object.entries(LEVEL_OF_EFFORT)) {
		const taken =
			Array.isArray(listed) && listed.length > 0
				? listed.includes(effort)
				: info[`supports_${effort}_reasoning_effort`];
		if (typeof taken === "boolean") levels[level] = taken ? effort : null;
	}
	return Object.keys(levels).length === 0 ? undefined : levels;
}

/** What a gateway's `/model/info` says of one model. */
export type ModelFacts = {
	readonly upstream?: string;
	readonly cost?: Partial<ModelCost>;
	readonly contextWindow?: number;
	readonly maxTokens?: number;
	readonly vision?: boolean;
	readonly reasoning?: boolean;
	readonly thinkingLevels?: ThinkingLevels;
	readonly adaptiveThinking?: boolean;
	/** Its prices for long requests, only the ones the gateway gives: `resolveModel` fills in the rest. */
	readonly costTiers?: readonly TierRates[];
	/** LiteLLM's kind of model: "chat", "responses", "embedding", "image_generation" and so on. */
	readonly mode?: string;
	readonly audioOutput?: boolean;
	/** Whether it is served at `/v1/chat/completions` and at `/v1/responses`, when LiteLLM lists its endpoints. */
	readonly chat?: boolean;
	readonly responses?: boolean;
	readonly tools?: boolean;
	readonly promptCaching?: boolean;
	/** Whether LiteLLM has a price for keeping a cached prompt an hour. */
	readonly hourCache?: boolean;
	readonly takesTemperature?: boolean;
	readonly maxCompletionTokens?: boolean;
	readonly streamOptions?: boolean;
	readonly retires?: string;
};

function finiteNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function perMillion(perToken: unknown): number | undefined {
	const value = finiteNumber(perToken);
	return value === undefined ? undefined : Math.round(value * 1_000_000 * 1_000_000) / 1_000_000;
}

/** LiteLLM's names of a price per token, by ours. */
const RATES = {
	input: "input_cost_per_token",
	output: "output_cost_per_token",
	cacheRead: "cache_read_input_token_cost",
	cacheWrite: "cache_creation_input_token_cost",
} as const;

type Rates = { input?: number; output?: number; cacheRead?: number; cacheWrite?: number };
type TierRates = Rates & { readonly inputTokensAbove: number };

/** The prices per million tokens in `info`, those named with `suffix`. */
function ratesOf(info: Readonly<Record<string, unknown>>, suffix = ""): Rates {
	const rates: Rates = {};
	for (const kind of Object.keys(RATES) as (keyof typeof RATES)[]) {
		const rate = perMillion(info[RATES[kind] + suffix]);
		if (rate !== undefined) rates[kind] = rate;
	}
	return rates;
}

/**
 * A model's prices for long requests: LiteLLM names them by their threshold (`input_cost_per_token_above_200k_tokens`)
 * or lists them with the `range` of input tokens each is for (`tiered_pricing`). A price a tier leaves out stays out.
 */
export function costTiersOf(info: Readonly<Record<string, unknown>>): TierRates[] {
	const tiers = new Map<number, Rates>();
	for (const key of Object.keys(info)) {
		const above = /^(?:input|output)_cost_per_token_above_(\d+)k_tokens$/.exec(key)?.[1];
		if (above === undefined) continue;
		const rates = ratesOf(info, `_above_${above}k_tokens`);
		if (Object.keys(rates).length > 0) tiers.set(Number(above) * 1_000, rates);
	}
	for (const tier of Array.isArray(info.tiered_pricing) ? info.tiered_pricing : []) {
		const from = finiteNumber(tier?.range?.[0]);
		if (from !== undefined && from > 0) tiers.set(from, ratesOf(tier));
	}
	return [...tiers].sort(([a], [b]) => a - b).map(([inputTokensAbove, rates]) => ({ inputTokensAbove, ...rates }));
}

/** `value` when it is a yes or a no: LiteLLM answers null for what it doesn't know. */
function yesNo(value: unknown): boolean | undefined {
	return typeof value === "boolean" ? value : undefined;
}

/** Whether `list` names one of `words`; `undefined` without a list. */
function names(list: unknown, ...words: readonly string[]): boolean | undefined {
	return Array.isArray(list) && list.length > 0 ? words.some((word) => list.includes(word)) : undefined;
}

/** `facts` without what is not known. */
function known<T extends object>(facts: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
	return Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== undefined)) as never;
}

/**
 * The facts a gateway's `GET /model/info` answer gives, by model name (`data` rows: `model_name`, `litellm_params.model`
 * the upstream model, `model_info` the costs per token and limits). A row with no name is skipped; a missing or
 * malformed answer is no facts at all.
 */
export function parseModelInfo(payload: unknown): Record<string, ModelFacts> {
	const rows =
		payload !== null && typeof payload === "object" && Array.isArray((payload as { data?: unknown }).data)
			? (payload as { data: unknown[] }).data
			: [];
	const facts: Record<string, ModelFacts> = {};
	for (const row of rows) {
		if (row === null || typeof row !== "object") continue;
		const entry = row as { model_name?: unknown; litellm_params?: unknown; model_info?: unknown };
		const name = typeof entry.model_name === "string" ? entry.model_name : undefined;
		if (name === undefined || name === "") continue;
		const params = (entry.litellm_params ?? {}) as Record<string, unknown>;
		const info = (entry.model_info ?? {}) as Record<string, unknown>;
		const pick = (key: string): unknown => info[key] ?? params[key];
		const upstream = typeof params.model === "string" && params.model !== "" ? params.model : undefined;
		const cost = ratesOf(info);
		const tiers = costTiersOf(info);
		// `max_tokens` is the older name, which for some models is the context window.
		const maxTokens = finiteNumber(pick("max_output_tokens")) || finiteNumber(pick("max_tokens"));
		const levels = thinkingLevelsOf(info);
		const alwaysOn = info.thinking_always_on === true;
		facts[name] = known({
			upstream,
			cost: Object.keys(cost).length === 0 ? undefined : cost,
			costTiers: tiers.length === 0 ? undefined : tiers,
			contextWindow: finiteNumber(pick("max_input_tokens")) || undefined,
			maxTokens: maxTokens || undefined,
			vision:
				yesNo(pick("supports_vision")) ??
				yesNo(info.supports_image_input) ??
				names(info.supported_modalities, "image"),
			reasoning: yesNo(pick("supports_reasoning")),
			thinkingLevels: alwaysOn ? { ...levels, off: null } : levels,
			adaptiveThinking: yesNo(info.supports_adaptive_thinking),
			mode: typeof info.mode === "string" && info.mode !== "" ? info.mode : undefined,
			audioOutput: yesNo(info.supports_audio_output),
			chat: names(info.supported_endpoints, "/v1/chat/completions"),
			responses: names(info.supported_endpoints, "/v1/responses"),
			tools: yesNo(info.supports_function_calling),
			promptCaching: yesNo(info.supports_prompt_caching),
			hourCache: finiteNumber(info.cache_creation_input_token_cost_above_1hr) === undefined ? undefined : true,
			takesTemperature: yesNo(info.supports_sampling_params),
			maxCompletionTokens: yesNo(info.supports_max_completion_tokens),
			streamOptions: yesNo(info.supports_stream_options),
			retires: typeof info.deprecation_date === "string" ? info.deprecation_date : undefined,
		});
	}
	return facts;
}

/** What a pi-ai provider's shipped catalog says of a model (the fields a LiteLLM model takes from its match). */
export type PiMatch = {
	readonly name?: string;
	readonly reasoning?: boolean;
	readonly input?: readonly string[];
	readonly contextWindow?: number;
	readonly maxTokens?: number;
	readonly cost?: ModelCost;
	readonly thinkingLevels?: ThinkingLevels;
	readonly adaptiveThinking?: boolean;
	readonly costTiers?: readonly CostTier[];
	readonly promptCache?: CatalogModel["promptCache"];
	readonly inputLimits?: CatalogModel["inputLimits"];
	readonly takesTemperature?: boolean;
	/** Whether each earlier answer must come back with its reasoning (pi-ai's `requiresReasoningContentOn…`). */
	readonly keepsReasoning?: boolean;
};

/**
 * How a model id is compared with pi-ai's catalogs: lower case, letters and digits only, a trailing date dropped. Of a
 * Claude, also what a cloud or a team puts around its name (`eu.anthropic.claude-opus-4-6-v1:0`, `claude-opus-4-6@default`).
 */
export function comparableId(id: string): string {
	const name = bareModelName(id.toLowerCase());
	const claude = name.indexOf("claude-");
	return (
		claude < 0
			? name
			: name
					.slice(claude)
					.replace(/@.*$/, "")
					.replace(/-v\d+(:\d+)?$/, "")
	)
		.replace(/-(20\d{6}|\d{8})$/, "")
		.replace(/[^a-z0-9]/g, "");
}

/** The API model `id` speaks: by its name, or the Responses API for one that is served nowhere else. */
function resolvedApi(id: string, facts: ModelFacts): LitellmApi {
	const api = apiForModel(facts.upstream ?? id);
	const only = facts.mode === "responses" || (facts.responses === true && facts.chat === false);
	return api === "openai-completions" && only ? "openai-responses" : api;
}

/** How long a model's provider keeps a cached prompt: the catalog's, or Anthropic's for a Claude it doesn't have. */
function promptCacheOf(id: string, facts: ModelFacts, match: PiMatch | undefined): CatalogModel["promptCache"] {
	if (facts.promptCaching === false) return undefined;
	if (match?.promptCache !== undefined) return match.promptCache;
	const claude = comparableId(facts.upstream ?? id).startsWith("claude");
	if (!claude || facts.promptCaching !== true) return undefined;
	return { short: 300, ...(facts.hourCache === true ? { long: 3_600 } : {}) };
}

/** What Pi must do differently on Chat Completions for a model (pi-ai's `compat`); most need nothing. */
function chatCompatOf(id: string, facts: ModelFacts, match: PiMatch | undefined): Record<string, JsonValue> {
	const claude = comparableId(facts.upstream ?? id).startsWith("claude");
	return {
		// A Claude caches only what a request marks; LiteLLM takes Anthropic's marks on this API too.
		...(claude && facts.promptCaching !== false ? { cacheControlFormat: "anthropic" } : {}),
		...(facts.maxCompletionTokens === false ? { maxTokensField: "max_tokens" } : {}),
		...(facts.streamOptions === false ? { supportsUsageInStreaming: false } : {}),
		...(match?.keepsReasoning === true ? { requiresReasoningContentOnAssistantMessages: true } : {}),
	};
}

/**
 * One model resolved from the gateway's list: facts from `/model/info` win, then pi-ai's shipped catalog for a model of
 * the same name (`match`), then the defaults (128k context, 8k output, no price, text only, no reasoning).
 */
export function resolveModel(id: string, facts: ModelFacts, match: PiMatch | undefined): CatalogModel {
	const cost: ModelCost = { ...FREE_COST, ...(match?.cost ?? {}), ...(facts.cost ?? {}) };
	const input =
		facts.vision === true ? ["text", "image"] : facts.vision === false ? ["text"] : [...(match?.input ?? ["text"])];
	// A level the gateway tells of wins over the catalog's.
	const thinkingLevels = { ...match?.thinkingLevels, ...facts.thinkingLevels };
	// The catalog's prices for long requests go with its own price, not with another one the gateway has.
	const samePrice = match?.cost !== undefined && cost.input === match.cost.input && cost.output === match.cost.output;
	// A price that the gateway's tier leaves out is the model's usual one, wherever that came from.
	const costTiers: readonly TierRates[] | undefined = facts.costTiers ?? (samePrice ? match?.costTiers : undefined);
	const chatCompat = chatCompatOf(id, facts, match);
	return {
		id,
		name: match?.name ?? bareModelName(id),
		api: resolvedApi(id, facts),
		reasoning: facts.reasoning ?? match?.reasoning ?? false,
		input,
		contextWindow: facts.contextWindow ?? match?.contextWindow ?? 128_000,
		maxTokens: facts.maxTokens ?? match?.maxTokens ?? 8_192,
		cost,
		...(Object.keys(thinkingLevels).length === 0 ? {} : { thinkingLevels }),
		...((facts.adaptiveThinking ?? match?.adaptiveThinking) === true ? { adaptiveThinking: true } : {}),
		...(Object.keys(chatCompat).length === 0 ? {} : { chatCompat }),
		...((facts.takesTemperature ?? match?.takesTemperature) === false ? { takesTemperature: false } : {}),
		...known({
			costTiers: costTiers === undefined ? undefined : costTiers.map((tier) => ({ ...cost, ...tier })),
			promptCache: promptCacheOf(id, facts, match),
			inputLimits: match?.inputLimits,
			tools: facts.tools,
			responses: facts.responses,
			retires: facts.retires,
		}),
	};
}

/** Pi's thinking levels, weakest first. */
export const THINKING_LEVELS = Object.values(LEVEL_OF_EFFORT);

/** The level map that offers `levels` and no others, each with the effort `model` has for it, or its own name. */
function levelMapOf(model: CatalogModel, levels: readonly string[]): Record<string, string | null> {
	const map: Record<string, string | null> = {};
	for (const [effort, level] of Object.entries(LEVEL_OF_EFFORT)) {
		if (!levels.includes(level)) map[level] = null;
		else map[level] = model.thinkingLevels?.[level] ?? effort;
	}
	// Off is said by leaving the effort out, unless the model has a word for it.
	if (levels.includes("off") && typeof model.thinkingLevels?.off !== "string") delete map.off;
	return map;
}

/** `model` with a person's `override` applied: each field it gives replaces the catalog's. */
export function applyOverride(model: CatalogModel, override: ModelOverride | undefined): CatalogModel {
	if (override === undefined) return model;
	return {
		...model,
		name: override.name ?? model.name,
		api: override.api ?? model.api,
		reasoning: override.reasoning ?? model.reasoning,
		contextWindow: override.contextWindow ?? model.contextWindow,
		maxTokens: override.maxTokens ?? model.maxTokens,
		cost: override.cost ?? model.cost,
		// A person's own price is for every request.
		...(override.cost === undefined ? {} : { costTiers: undefined }),
		...(override.images === undefined ? {} : { input: override.images ? ["text", "image"] : ["text"] }),
		...(override.levels === undefined ? {} : { thinkingLevels: levelMapOf(model, override.levels) }),
		...(override.adaptiveThinking === undefined ? {} : { adaptiveThinking: override.adaptiveThinking }),
	};
}

/** Whether a person hid `model` (it stays in the catalog but is not offered). */
export function isHidden(config: GatewayConfig, id: string): boolean {
	return config.overrides[id]?.hidden === true;
}

/**
 * Make picker labels unambiguous when distinct gateway model ids match one pi-ai catalog name. The picker displays
 * `name` (not `id`), so e.g. two GLM deployments can otherwise both appear as `glm-5.3` even though their ids differ.
 */
export function disambiguateModelNames(models: readonly CatalogModel[]): CatalogModel[] {
	const counts = new Map<string, number>();
	for (const model of models) counts.set(model.name, (counts.get(model.name) ?? 0) + 1);
	return models.map((model) => ((counts.get(model.name) ?? 0) > 1 ? { ...model, name: model.id } : model));
}

/** The models a gateway offers now: its catalog with overrides applied, hidden ones left out, in catalog order. */
export function effectiveModels(config: GatewayConfig): CatalogModel[] {
	const visible = config.catalog
		.filter((model) => !isHidden(config, model.id))
		.map((model) => applyOverride(model, config.overrides[model.id]));
	return disambiguateModelNames(visible);
}

/** Model `id` as the gateway offers it now, overrides applied; `undefined`: not in the catalog, or hidden. */
export function effectiveModel(config: GatewayConfig, id: string): CatalogModel | undefined {
	return effectiveModels(config).find((model) => model.id === id);
}

/** The API model `id` speaks now, overrides applied; `undefined`: unknown model. */
export function apiOfModel(config: GatewayConfig, id: string): LitellmApi | undefined {
	const override = config.overrides[id]?.api;
	if (override !== undefined) return override;
	const found = config.catalog.find((model) => model.id === id);
	return found?.api ?? (config.catalog.length === 0 ? apiForModel(id) : undefined);
}

/**
 * A pi-ai model definition (plain JSON) of `model`, at the address its API takes from gateway `origin`. A thinking level
 * goes to LiteLLM as `reasoning_effort` (Chat Completions), `reasoning.effort` (Responses) or, on Anthropic's API, as the
 * `thinking` the model takes, which LiteLLM passes on as it is: an effort for the newer Claudes, tokens for the older.
 */
export function piModelOf(model: CatalogModel, origin: string, provider: string, override?: ModelOverride) {
	const found =
		model.api === "openai-completions"
			? { ...model.chatCompat }
			: model.api === "anthropic-messages"
				? {
						...(model.adaptiveThinking === true ? { forceAdaptiveThinking: true } : {}),
						...(model.takesTemperature === false ? { supportsTemperature: false } : {}),
					}
				: {};
	const compat = { ...found, ...override?.compat };
	return {
		id: model.id,
		name: model.name,
		api: model.api,
		provider,
		baseUrl: baseUrlFor(model.api, origin),
		reasoning: model.reasoning,
		input: [...model.input],
		cost: {
			...model.cost,
			...(model.costTiers === undefined ? {} : { tiers: model.costTiers.map((tier) => ({ ...tier })) }),
		},
		contextWindow: model.contextWindow,
		maxTokens: model.maxTokens,
		...(model.thinkingLevels === undefined ? {} : { thinkingLevelMap: { ...model.thinkingLevels } }),
		...(model.promptCache === undefined ? {} : { promptCache: { ...model.promptCache } }),
		...(model.inputLimits === undefined ? {} : { inputLimits: { ...model.inputLimits } }),
		...(override?.fields === undefined ? {} : { samplingParams: { ...override.fields } }),
		...(override?.headers === undefined ? {} : { headers: { ...override.headers } }),
		...(Object.keys(compat).length === 0 ? {} : { compat }),
	};
}

/** What LiteLLM's response headers say of one call: its cost (USD), the call's id, the deployment and the key's spend. */
export type HeaderFacts = {
	readonly cost?: number;
	readonly costInput?: number;
	readonly costOutput?: number;
	readonly costCacheRead?: number;
	readonly costCacheWrite?: number;
	readonly callId?: string;
	readonly modelGroup?: string;
	readonly modelId?: string;
	readonly keySpend?: number;
};

/** A header's number: a finite, non-negative decimal; `undefined` otherwise. */
function headerNumber(value: string | undefined): number | undefined {
	if (value === undefined) return undefined;
	const trimmed = value.trim();
	if (trimmed === "" || !/^[0-9]+(\.[0-9]+)?$/.test(trimmed)) return undefined;
	const number = Number(trimmed);
	return Number.isFinite(number) && number >= 0 ? number : undefined;
}

/**
 * The LiteLLM headers of one response, by lower-case name: `x-litellm-response-cost` and its components,
 * `x-litellm-call-id`, `x-litellm-model-group`, `x-litellm-model-id` and `x-litellm-key-spend`. On a streamed response
 * the cost header is 0 (written before the stream is consumed): a caller trusts it only when it is above 0.
 */
export function headerFacts(headers: Record<string, string | undefined> | undefined): HeaderFacts {
	if (headers === undefined) return {};
	const lower: Record<string, string | undefined> = {};
	for (const [name, value] of Object.entries(headers)) lower[name.toLowerCase()] = value;
	const cost = headerNumber(lower["x-litellm-response-cost"]);
	const costInput = headerNumber(lower["x-litellm-response-cost-input"]);
	const costOutput = headerNumber(lower["x-litellm-response-cost-output"]);
	const costCacheRead = headerNumber(lower["x-litellm-response-cost-cache-read"]);
	const costCacheWrite = headerNumber(lower["x-litellm-response-cost-cache-creation"]);
	const keySpend = headerNumber(lower["x-litellm-key-spend"]);
	const callId = lower["x-litellm-call-id"]?.trim();
	const modelGroup = lower["x-litellm-model-group"]?.trim();
	const modelId = lower["x-litellm-model-id"]?.trim();
	return {
		...(cost === undefined ? {} : { cost }),
		...(costInput === undefined ? {} : { costInput }),
		...(costOutput === undefined ? {} : { costOutput }),
		...(costCacheRead === undefined ? {} : { costCacheRead }),
		...(costCacheWrite === undefined ? {} : { costCacheWrite }),
		...(keySpend === undefined ? {} : { keySpend }),
		...(callId === undefined || callId === "" ? {} : { callId }),
		...(modelGroup === undefined || modelGroup === "" ? {} : { modelGroup }),
		...(modelId === undefined || modelId === "" ? {} : { modelId }),
	};
}

function costValue(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/**
 * The cost a gateway put in a streamed event, when it does (`litellm.include_cost_in_streaming_usage` on the gateway):
 * a `response_cost` or `cost` field of the event's `usage` (the event itself or nested under `message`, `chunk`,
 * `data` or `response`). `undefined` when there is none.
 */
export function streamCostOf(data: unknown): number | undefined {
	if (data === null || typeof data !== "object") return undefined;
	const event = data as Record<string, unknown>;
	const carriers = [event, event.message, event.chunk, event.data, event.response];
	for (const carrier of carriers) {
		if (carrier === null || typeof carrier !== "object") continue;
		const usage = (carrier as Record<string, unknown>).usage;
		if (usage === null || typeof usage !== "object") continue;
		const fields = usage as Record<string, unknown>;
		const cost = costValue(fields.response_cost) ?? costValue(fields.cost);
		if (cost !== undefined) return cost;
	}
	return undefined;
}

/** The most each of a model's JSON settings may be, in characters. */
export const MAX_JSON = 4_000;

/** The request fields Pi writes itself: one put over them would break the conversation. */
const OWN_FIELDS: readonly string[] = ["model", "messages", "input", "instructions", "stream", "tools"];

/** The headers that carry the key or the message itself. */
const OWN_HEADERS: readonly string[] = [
	"authorization",
	"x-api-key",
	"x-litellm-api-key",
	"host",
	"cookie",
	"content-type",
	"content-length",
];

/** Whether `fields` may go into a request's body. */
export function goodFields(fields: Readonly<Record<string, unknown>>): boolean {
	return JSON.stringify(fields).length <= MAX_JSON && !Object.keys(fields).some((name) => OWN_FIELDS.includes(name));
}

/** Whether `headers` may go with a request: real header names and one-line values, none that carries the key. */
export function goodHeaders(headers: Readonly<Record<string, unknown>>): boolean {
	return (
		JSON.stringify(headers).length <= MAX_JSON &&
		Object.entries(headers).every(
			([name, value]) =>
				/^[\w!#$%&'*+.^`|~-]+$/.test(name) &&
				!OWN_HEADERS.includes(name.toLowerCase()) &&
				typeof value === "string" &&
				/^[\t\x20-\x7e]*$/.test(value),
		)
	);
}

/** Whether `compat` holds only options pi-ai knows, each with a value it takes. */
export function goodCompat(compat: Readonly<Record<string, unknown>>): boolean {
	const options = (ProviderCompatSchema as unknown as { readonly properties: Readonly<Record<string, unknown>> })
		.properties;
	return (
		JSON.stringify(compat).length <= MAX_JSON &&
		Object.keys(compat).every((name) => Object.hasOwn(options, name)) &&
		checkValue(ProviderCompatSchema, compat) === undefined
	);
}

/** A model's override checked: each number in range, the name short; `undefined` when it is malformed. */
export function checkedOverride(override: ModelOverride): ModelOverride | undefined {
	if (override.name !== undefined && (override.name.trim() === "" || override.name.length > 200)) return undefined;
	for (const value of [override.contextWindow, override.maxTokens]) {
		if (value !== undefined && (!Number.isFinite(value) || value <= 0 || value > MAX_TOKENS)) return undefined;
	}
	if (override.cost !== undefined) {
		for (const value of Object.values(override.cost)) {
			if (!Number.isFinite(value) || value < 0 || value > MAX_PRICE) return undefined;
		}
	}
	if (override.levels !== undefined) {
		if (!override.levels.every((level) => THINKING_LEVELS.includes(level))) return undefined;
		// Off alone is thinking turned off, which is another setting.
		if (!override.levels.some((level) => level !== "off")) return undefined;
	}
	if (override.fields !== undefined && !goodFields(override.fields)) return undefined;
	if (override.headers !== undefined && !goodHeaders(override.headers)) return undefined;
	if (override.compat !== undefined && !goodCompat(override.compat)) return undefined;
	return override;
}
