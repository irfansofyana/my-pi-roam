// The LiteLLM plugin's data: its model provider kind (`litellm.models`, implementing `pi.providers.model-provider`),
// the APIs its models speak, and the shapes its gateway configuration and model overrides have. Data only: every facet
// imports it.

import { arr, bool, map, nul, num, obj, oneOf, opt, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { litellmPlugin } from "./plugin.ts";

/** The pi-ai provider id of every LiteLLM gateway's models (no pi-ai provider has this id). */
export const LITELLM_TYPE = "litellm" as ProviderTypeId;

/** The provider name everyone let in sees (a gateway's own name is its thing's name). */
export const LITELLM_NAME = "LiteLLM";

/** The APIs a LiteLLM gateway's models may be set to speak. */
export const LITELLM_APIS = ["openai-completions", "anthropic-messages", "openai-responses"] as const;

/** An API a LiteLLM model speaks. */
export const LitellmApi = oneOf(...LITELLM_APIS);

/** An API a LiteLLM model speaks (see `LITELLM_APIS`). */
export type LitellmApi = Static<typeof LitellmApi>;

/**
 * One LiteLLM gateway (`litellm.models`): a model provider for one LiteLLM proxy at its address, made by the plugin
 * from Settings → This Pi → LiteLLM gateways. Its models are the gateway's list (`/v1/models`, refreshed now and
 * then); `authorize` gives the gateway's key (in Pi's vault) and the address its model's API takes.
 */
export const LitellmModels = litellmPlugin.thing("models", {
	implements: ModelProvider,
	version: 2,
	ticks: {},
	input: obj({}),
});

/** A model's price per million tokens, as pi-ai's model definitions hold it. */
export const ModelCost = obj({ input: num(), output: num(), cacheRead: num(), cacheWrite: num() });

/** A model's price per million tokens (see `ModelCost`). */
export type ModelCost = Static<typeof ModelCost>;

/** No price: a model with no catalog price and no override. */
export const FREE_COST: ModelCost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** One model as its gateway listed it and the plugin resolved it, before a person's override. */
export const CatalogModel = obj({
	id: str(),
	name: str(),
	api: LitellmApi,
	reasoning: bool(),
	input: arr(str()),
	contextWindow: num(),
	maxTokens: num(),
	cost: ModelCost,
	/** By Pi's thinking level, the effort the model takes for it; null: not offered. None saved: the usual levels. */
	thinkingLevels: opt(map(union([str(), nul()]))),
	/** Whether a Claude takes an effort (adaptive thinking) in place of a budget of tokens, which newer ones refuse. */
	adaptiveThinking: opt(bool()),
});

/** One catalog model (see `CatalogModel`). */
export type CatalogModel = Static<typeof CatalogModel>;

/** A person's overrides for one model: each field given replaces what the catalog resolved. */
export const ModelOverride = obj({
	api: opt(LitellmApi),
	name: opt(str()),
	reasoning: opt(bool()),
	contextWindow: opt(num()),
	maxTokens: opt(num()),
	cost: opt(ModelCost),
	hidden: opt(bool()),
});

/** A person's overrides for one model (see `ModelOverride`). */
export type ModelOverride = Static<typeof ModelOverride>;

/** A gateway's stored configuration (its thing value `config`): address, the vault's keys, its catalog and overrides. */
export const GatewayConfig = obj({
	/** The gateway's address, normalised: no trailing slash, no trailing `/v1` (`""`: not set yet). */
	baseUrl: str(),
	/** The Secrets token of the gateway's API key, the one requests use (`""`: none saved). */
	keyToken: str(),
	/** The Secrets token of the gateway's admin key, used only for `/model/info` and `/key/info` (`""`: none). */
	adminToken: str(),
	/** The models the last refresh listed and resolved, before overrides. */
	catalog: arr(CatalogModel),
	/** When the models were last refreshed (epoch ms; 0: never). */
	refreshedAt: num(),
	/** Per model id, a person's overrides. */
	overrides: map(ModelOverride),
	/** What the last refresh or key change met ("" none), for Settings to show. */
	problem: str(),
});

/** A gateway's configuration (see `GatewayConfig`). */
export type GatewayConfig = Static<typeof GatewayConfig>;

/** A gateway nothing was set on yet. */
export const EMPTY_GATEWAY: GatewayConfig = {
	baseUrl: "",
	keyToken: "",
	adminToken: "",
	catalog: [],
	refreshedAt: 0,
	overrides: {},
	problem: "",
};
