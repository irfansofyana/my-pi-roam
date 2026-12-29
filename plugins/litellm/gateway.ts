// The LiteLLM plugin's pure logic: addresses, which API a model speaks, the gateway's model list and facts, cost
// headers, and a model's effective definition from the catalog and a person's override. No I/O here: the server calls
// these and the tests pin them.

import {
	type CatalogModel,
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

/** The model ids a gateway's `GET /v1/models` answer lists (its `data` rows' `id`s), in order, the chat ones kept. */
export function parseModelIds(payload: unknown): string[] {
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
		if (isChatModel(id)) ids.push(id);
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
};

function finiteNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function perMillion(perToken: unknown): number | undefined {
	const value = finiteNumber(perToken);
	return value === undefined ? undefined : Math.round(value * 1_000_000 * 1_000_000) / 1_000_000;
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
		const cost: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number } = {};
		const input = perMillion(info.input_cost_per_token);
		const output = perMillion(info.output_cost_per_token);
		const cacheRead = perMillion(info.cache_read_input_token_cost);
		const cacheWrite = perMillion(info.cache_creation_input_token_cost);
		if (input !== undefined) cost.input = input;
		if (output !== undefined) cost.output = output;
		if (cacheRead !== undefined) cost.cacheRead = cacheRead;
		if (cacheWrite !== undefined) cost.cacheWrite = cacheWrite;
		const contextWindow = finiteNumber(pick("max_input_tokens"));
		const maxTokens = finiteNumber(pick("max_tokens"));
		const vision = pick("supports_vision");
		const reasoning = pick("supports_reasoning");
		const thinkingLevels = thinkingLevelsOf(info);
		const known: ModelFacts = {
			...(upstream === undefined ? {} : { upstream }),
			...(Object.keys(cost).length === 0 ? {} : { cost }),
			...(contextWindow === undefined || contextWindow === 0 ? {} : { contextWindow }),
			...(maxTokens === undefined || maxTokens === 0 ? {} : { maxTokens }),
			...(typeof vision === "boolean" ? { vision } : {}),
			...(typeof reasoning === "boolean" ? { reasoning } : {}),
			...(thinkingLevels === undefined ? {} : { thinkingLevels }),
		};
		facts[name] = known;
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

/**
 * One model resolved from the gateway's list: facts from `/model/info` win, then pi-ai's shipped catalog for a model of
 * the same name (`match`), then the defaults (128k context, 8k output, no price, text only, no reasoning).
 */
export function resolveModel(id: string, facts: ModelFacts, match: PiMatch | undefined): CatalogModel {
	const api = apiForModel(facts.upstream ?? id);
	const cost: ModelCost = { ...FREE_COST, ...(match?.cost ?? {}), ...(facts.cost ?? {}) };
	const input =
		facts.vision === true ? ["text", "image"] : facts.vision === false ? ["text"] : [...(match?.input ?? ["text"])];
	// A level the gateway tells of wins over the catalog's.
	const thinkingLevels = { ...match?.thinkingLevels, ...facts.thinkingLevels };
	return {
		id,
		name: match?.name ?? bareModelName(id),
		api,
		reasoning: facts.reasoning ?? match?.reasoning ?? false,
		input,
		contextWindow: facts.contextWindow ?? match?.contextWindow ?? 128_000,
		maxTokens: facts.maxTokens ?? match?.maxTokens ?? 8_192,
		cost,
		...(Object.keys(thinkingLevels).length === 0 ? {} : { thinkingLevels }),
		...(match?.adaptiveThinking === true ? { adaptiveThinking: true } : {}),
	};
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
export function piModelOf(model: CatalogModel, origin: string, provider: string) {
	return {
		id: model.id,
		name: model.name,
		api: model.api,
		provider,
		baseUrl: baseUrlFor(model.api, origin),
		reasoning: model.reasoning,
		input: [...model.input],
		cost: { ...model.cost },
		contextWindow: model.contextWindow,
		maxTokens: model.maxTokens,
		...(model.thinkingLevels === undefined ? {} : { thinkingLevelMap: { ...model.thinkingLevels } }),
		...(model.api === "anthropic-messages" && model.adaptiveThinking === true
			? { compat: { forceAdaptiveThinking: true } }
			: {}),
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
	return override;
}
