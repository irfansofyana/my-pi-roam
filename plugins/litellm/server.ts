// The LiteLLM plugin on the server: the gateway kind (`litellm.models`, a model provider) over its thing value, the
// per-gateway object the settings and the kind share (keys in Pi's vault, the model list fetched and resolved,
// overrides), and the owners' settings object (`GatewayAdmin`). Keys stay on the server: never logged, sent to a page
// or a worker, or put in an answer.

import {
	type Api,
	arr,
	type Ctx,
	defineFacet,
	type EpochMs,
	invalid,
	type JsonValue,
	type Model,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	ThingId,
} from "@earendil-works/pi-roam/v1";
import {
	DEFAULT_PROMPT_CACHE,
	type ModelInfo,
	type ModelProviderInfo,
	type ModelsRefreshedAt,
	PromptCache,
	type PromptCacheChange,
} from "@earendil-works/pi-roam/v1/providers";
import { admitOwner, loadProvider, makeThing, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	ModelDefinitions,
	ModelRows,
	modelInfo,
	modelRows,
	setPromptCache,
} from "@earendil-works/pi-roam/v1/server/providers";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	type CatalogModel,
	EMPTY_GATEWAY,
	GatewayConfig,
	type GatewayConfig as GatewayConfigType,
	LITELLM_NAME,
	LITELLM_TYPE,
	type LitellmApi,
	LitellmModels,
	type ModelOverride,
} from "./contract.ts";
import {
	apiForModel,
	apiOfModel,
	applyOverride,
	baseUrlFor,
	checkedOverride,
	comparableId,
	disambiguateModelNames,
	effectiveModel,
	effectiveModels,
	MAX_KEY_CHARS,
	type ModelFacts,
	normalizeBaseUrl,
	type PiMatch,
	parseModelIds,
	parseModelInfo,
	piModelOf,
	resolveModel,
} from "./gateway.ts";
import {
	type ConfigureArgs,
	GatewayAdmin,
	type GatewayDetail,
	GatewayIndex,
	GatewayOf,
	type GatewayRow,
	type ModelView,
	type UsageAnswer,
} from "./own.ts";
import { litellmPlugin } from "./plugin.ts";

/** Each gateway's configuration: address, the vault's key tokens, its catalog, its overrides. */
const GatewayConfigValue = litellmPlugin.thingValue(LitellmModels, "config", {
	version: 3,
	schema: GatewayConfig,
	empty: EMPTY_GATEWAY,
	// Versions 2 and 3 only added optional fields to a catalog model and an override: an older value already matches the
	// schema, so it is read as it is. The new facts come with the next refresh.
	migrate: (old) => old as GatewayConfig,
});

/** Each gateway's prompt cache settings. */
const PromptCacheValue = litellmPlugin.thingValue(LitellmModels, "prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: DEFAULT_PROMPT_CACHE,
});

/** The gateway things the plugin made, in the order they were added. */
const GatewayIndexDoc = litellmPlugin.document("gateways", {
	version: 1,
	schema: GatewayIndex,
	persist: true,
	checkpointWhen: () => true,
	initial: () => ({ items: [] }),
});

/** The gateway things the plugin made: the ids in the order they were added (the index document). */
const GatewayStoreOf = litellmPlugin.local("gateway-store", {
	version: 1,
	params: {},
	members: {
		ids: method(obj({}), arr(ThingId)),
		add: method(obj({ provider: ThingId }), nul()),
		remove: method(obj({ provider: ThingId }), nul()),
	},
});

/** One gateway's models as rows, for its `models` list. */
const GatewayModels = litellmPlugin.local("model-rows", {
	version: 1,
	params: { provider: ThingId },
	members: { rows: ModelRows },
});

/** Text of bytes from the vault. */
const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

/** An error's text. */
function errorText(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** An address a model's definition carries when the gateway has none yet (never called). */
const NO_ADDRESS = "http://localhost:0";

/** A finite number, or undefined. */
function finiteNumber(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

// pi-ai's providers by the prefix LiteLLM puts in a model's upstream name (anthropic/claude-sonnet-4-5).
const PI_PROVIDER_BY_PREFIX: Record<string, string> = {
	anthropic: "anthropic",
	openai: "openai",
	google: "google",
	gemini: "google",
	vertex: "google-vertex",
	"vertex-ai": "google-vertex",
	deepseek: "deepseek",
	mistral: "mistral",
	groq: "groq",
	xai: "xai",
	moonshot: "moonshotai",
	moonshotai: "moonshotai",
	kimi: "moonshotai",
	bedrock: "amazon-bedrock",
	"amazon-bedrock": "amazon-bedrock",
	azure: "azure",
	openrouter: "openrouter",
	together: "together",
	fireworks: "fireworks",
	cerebras: "cerebras",
	minimax: "minimax",
	zai: "zai",
	nvidia: "nvidia",
	huggingface: "huggingface",
};

// pi-ai's providers by how the names of their models start.
const PI_PROVIDER_BY_NAME: readonly (readonly [RegExp, string])[] = [
	[/^(gpt|o[134]|chatgpt|codex)/, "openai"],
	[/^gemini/, "google"],
	[/^deepseek/, "deepseek"],
	[/^(mistral|magistral|codestral|pixtral|devstral)/, "mistral"],
	[/^grok/, "xai"],
	[/^(kimi|moonshot)/, "moonshotai"],
];

/**
 * Which of pi-ai's providers may know a model id (upstream or as LiteLLM lists it), the likeliest first: the one
 * of its prefix, then the one its name tells. A Claude is looked up at Anthropic first, wherever it runs.
 */
function piProvidersOf(id: string): string[] {
	const segments = id
		.toLowerCase()
		.split("/")
		.filter((part) => part !== "");
	const prefixed = segments.slice(0, -1).flatMap((part) => PI_PROVIDER_BY_PREFIX[part.replaceAll("_", "-")] ?? []);
	const name = segments[segments.length - 1] ?? "";
	if (name.includes("claude-")) return ["anthropic", ...prefixed];
	const named = PI_PROVIDER_BY_NAME.flatMap(([pattern, provider]) => (pattern.test(name) ? [provider] : []));
	return [...prefixed, ...named];
}

/** What of a catalog model's `compat` is the model's own, not its provider's address's: that holds behind LiteLLM too. */
function compatOf(compat: unknown): Pick<PiMatch, "adaptiveThinking" | "takesTemperature" | "keepsReasoning"> {
	const said = (compat ?? {}) as Readonly<Record<string, unknown>>;
	return {
		adaptiveThinking: said.forceAdaptiveThinking === true,
		...(said.supportsTemperature === false ? { takesTemperature: false } : {}),
		...(said.requiresReasoningContentOnAssistantMessages === true ? { keepsReasoning: true } : {}),
	};
}

type PiModel = { readonly id: string } & PiMatch;

/** pi-ai's shipped catalogs loaded so far, by provider id. */
const PI_MODELS = new Map<string, Promise<readonly PiModel[]>>();

/** pi-ai's shipped models for provider `providerType`, by id (loaded once; none when pi-ai has none or it fails). */
function piModels(providerType: string): Promise<readonly PiModel[]> {
	let made = PI_MODELS.get(providerType);
	if (made === undefined) {
		made = (async () => {
			try {
				const provider = await loadProvider(providerType as never);
				if (provider === undefined) return [];
				return provider.getModels().map((model) => ({
					id: model.id,
					name: model.name,
					reasoning: model.reasoning,
					input: [...model.input],
					contextWindow: model.contextWindow,
					maxTokens: model.maxTokens,
					cost: {
						input: model.cost.input,
						output: model.cost.output,
						cacheRead: model.cost.cacheRead,
						cacheWrite: model.cost.cacheWrite,
					},
					...(model.thinkingLevelMap === undefined ? {} : { thinkingLevels: { ...model.thinkingLevelMap } }),
					...(model.cost.tiers === undefined ? {} : { costTiers: model.cost.tiers.map((tier) => ({ ...tier })) }),
					...(model.promptCache === undefined ? {} : { promptCache: { ...model.promptCache } }),
					...(model.inputLimits === undefined
						? {}
						: { inputLimits: structuredClone(model.inputLimits) as unknown as Record<string, JsonValue> }),
					...compatOf(model.compat),
				}));
			} catch {
				return [];
			}
		})();
		PI_MODELS.set(providerType, made);
	}
	return made;
}

/** What pi-ai's shipped catalog says of model `id` (or its upstream), for the fields a LiteLLM model takes from it. */
async function matchPi(id: string, upstream: string | undefined): Promise<PiMatch | undefined> {
	const source = upstream ?? id;
	// The model behind a name counts before the name: a team may call any model what it likes.
	const wanted = [comparableId(source), comparableId(id)];
	const providers = new Set([...piProvidersOf(source), ...piProvidersOf(id)]);
	let found: PiModel | undefined;
	for (const provider of providers) {
		const models = await piModels(provider);
		for (const name of wanted) found ??= models.find((model) => comparableId(model.id) === name);
		if (found !== undefined) break;
	}
	return found;
}

/** The gateway's model ids resolved to catalog models: facts from /model/info, pi-ai's catalog, then the defaults. */
async function resolveCatalog(ids: readonly string[], facts: Record<string, ModelFacts>): Promise<CatalogModel[]> {
	const out: CatalogModel[] = [];
	for (const id of ids) {
		const known = facts[id] ?? {};
		out.push(resolveModel(id, known, await matchPi(id, known.upstream)));
	}
	return out;
}

/** One JSON GET: whether it answered 2xx, its status and its parsed body (undefined when it was not JSON). */
async function getJson(
	url: string,
	headers: Record<string, string>,
	signal: AbortSignal | undefined,
): Promise<{ ok: boolean; status: number; body: unknown }> {
	const response = await fetch(url, { headers, signal, redirect: "follow" });
	let body: unknown;
	try {
		body = await response.json();
	} catch {
		body = undefined;
	}
	return { ok: response.ok, status: response.status, body };
}

/** A model, its override applied, as a pi-ai definition (plain JSON) at `config`'s address. */
function definitionOf(model: CatalogModel, config: GatewayConfigType): JsonValue {
	const origin = config.baseUrl === "" ? NO_ADDRESS : config.baseUrl;
	return piModelOf(model, origin, LITELLM_TYPE, config.overrides[model.id]) as unknown as JsonValue;
}

/** One model's row for the model picker (its summary and thinking levels). */
function infoOf(model: CatalogModel, config: GatewayConfigType): ModelInfo {
	return modelInfo(definitionOf(model, config) as unknown as Model<Api>);
}

/** One model as its gateway's sheet shows it. */
function viewOf(model: CatalogModel, config: GatewayConfigType): ModelView {
	const override = config.overrides[model.id];
	const effective = applyOverride(model, override);
	const thinking = infoOf({ ...effective, reasoning: true }, config).thinkingLevels;
	return {
		id: model.id,
		name: effective.name,
		api: effective.api,
		inferred: model.api,
		reasoning: effective.reasoning,
		levels: [...thinking],
		adaptiveThinking: effective.adaptiveThinking === true,
		images: effective.input.includes("image"),
		contextWindow: effective.contextWindow,
		maxTokens: effective.maxTokens,
		cost: { ...effective.cost },
		costTiers: (effective.costTiers ?? []).map((tier) => ({ ...tier })),
		tools: model.tools !== false,
		responses: model.responses === true,
		retires: model.retires ?? "",
		hidden: override?.hidden === true,
		overridden: override !== undefined,
		override: override === undefined ? null : { ...override },
	};
}

export default defineFacet((host, self) => {
	host.serve(GatewayStoreOf, (_params, self) => {
		const index = self.document(GatewayIndexDoc);
		return {
			ids: async () => index.value.items.map((item) => item.provider),
			add: async ({ provider }: { readonly provider: ThingId }, ctx: Ctx<PiRoamPrincipal>) => {
				await index.change((draft) => {
					const items = draft.items as { provider: ThingId }[];
					if (!items.some((item) => item.provider === provider)) items.push({ provider });
				}, ctx);
				return null;
			},
			remove: async ({ provider }: { readonly provider: ThingId }, ctx: Ctx<PiRoamPrincipal>) => {
				await index.change((draft) => {
					const items = draft.items as { provider: ThingId }[];
					const at = items.findIndex((item) => item.provider === provider);
					if (at >= 0) items.splice(at, 1);
				}, ctx);
				return null;
			},
		};
	});

	host.serve(
		GatewayOf,
		({ provider }, self) => {
			const value = GatewayConfigValue.at(self, provider as never);
			const promptCache = PromptCacheValue.at(self, provider as never);
			const secrets = self.get(Secrets, {});
			const current = (): GatewayConfigType => value.value.value;

			const readKey = async (token: string, ctx: Ctx<PiRoamPrincipal>): Promise<string> => {
				if (token === "") return "";
				try {
					return await withSecret(secrets, { thing: provider, token }, decode, ctx);
				} catch {
					return "";
				}
			};

			const saveKey = async (key: string, previous: string, ctx: Ctx<PiRoamPrincipal>): Promise<string> => {
				const clean = key.trim();
				if (clean === "" || /\s/.test(clean))
					throw invalid("args", "litellm: an API key is one line with no spaces.");
				if (clean.length > MAX_KEY_CHARS) throw invalid("args", "litellm: the API key is too long.");
				const bytes = new TextEncoder().encode(clean);
				let token: string;
				try {
					token = await secrets.put({ thing: provider, value: bytes }, ctx);
				} finally {
					bytes.fill(0);
				}
				if (previous !== "" && previous !== token) {
					await secrets.remove({ thing: provider, token: previous }, ctx).catch(() => undefined);
				}
				return token;
			};

			const refreshNow = async (ctx: Ctx<PiRoamPrincipal>): Promise<GatewayConfigType> => {
				const before = current();
				const fail = async (problem: string): Promise<GatewayConfigType> => {
					await value.update((config) => ({ ...config, problem }), ctx);
					return current();
				};
				if (before.baseUrl === "") return await fail("No address set.");
				const key = await readKey(before.keyToken, ctx);
				if (key === "") return await fail("No API key saved.");
				const auth = { Authorization: `Bearer ${key}`, Accept: "application/json" };
				let listed: unknown;
				try {
					const res = await getJson(`${before.baseUrl}/v1/models`, auth, ctx.abortSignal);
					if (!res.ok) return await fail(`The gateway answered ${res.status} to /v1/models.`);
					listed = res.body;
				} catch (error) {
					return await fail(`Could not reach ${before.baseUrl}: ${errorText(error)}`);
				}
				let facts: Record<string, ModelFacts> = {};
				// The API key may read /model/info too, of the models it has: it is asked when no admin key answers.
				const adminKey = await readKey(before.adminToken, ctx);
				for (const infoKey of adminKey === "" ? [key] : [adminKey, key]) {
					try {
						const res = await getJson(
							`${before.baseUrl}/model/info`,
							{ Authorization: `Bearer ${infoKey}`, Accept: "application/json" },
							ctx.abortSignal,
						);
						if (!res.ok) continue;
						facts = parseModelInfo(res.body);
						break;
					} catch {
						// No facts: the list and pi-ai's catalog still resolve the models.
					}
				}
				const catalog = disambiguateModelNames(await resolveCatalog(parseModelIds(listed, facts), facts));
				await value.update((config) => ({ ...config, catalog, refreshedAt: Date.now(), problem: "" }), ctx);
				return current();
			};

			const usageNow = async (ctx: Ctx<PiRoamPrincipal>): Promise<UsageAnswer> => {
				const config = current();
				if (config.adminToken === "" || config.baseUrl === "") return { kind: "noAdminKey" };
				const adminKey = await readKey(config.adminToken, ctx);
				if (adminKey === "") return { kind: "noAdminKey" };
				const key = await readKey(config.keyToken, ctx);
				const url = `${config.baseUrl}/key/info${key === "" ? "" : `?key=${encodeURIComponent(key)}`}`;
				try {
					const res = await getJson(
						url,
						{ Authorization: `Bearer ${adminKey}`, Accept: "application/json" },
						ctx.abortSignal,
					);
					if (!res.ok) return { kind: "failed", why: `The gateway answered ${res.status} to /key/info.` };
					const body = res.body as { info?: Record<string, unknown> } | undefined;
					const info = body?.info ?? (res.body as Record<string, unknown> | undefined) ?? {};
					const spend = finiteNumber(info.spend) ?? 0;
					const maxBudget = finiteNumber(info.max_budget);
					const reset = info.budget_reset_at;
					const resetNumber = finiteNumber(reset);
					const budgetResetAt =
						typeof reset === "string"
							? reset
							: resetNumber === undefined
								? undefined
								: new Date(resetNumber).toISOString();
					return {
						kind: "ok",
						spend,
						...(maxBudget === undefined ? {} : { maxBudget }),
						...(budgetResetAt === undefined ? {} : { budgetResetAt }),
					};
				} catch (error) {
					return { kind: "failed", why: errorText(error) };
				}
			};

			return {
				config: value.value,
				promptCache: promptCache.value,
				setPromptCache: (change: PromptCacheChange, ctx: Ctx<PiRoamPrincipal>) =>
					setPromptCache(promptCache, change, ctx),
				configure: async (
					args: { baseUrl?: string; apiKey?: string; adminKey?: string; clearAdminKey?: boolean },
					ctx: Ctx<PiRoamPrincipal>,
				) => {
					const before = current();
					let baseUrl: string | undefined;
					if (args.baseUrl !== undefined) {
						const normalized = normalizeBaseUrl(args.baseUrl);
						if (normalized === undefined) throw invalid("args", "litellm: the address must be an http(s) URL.");
						baseUrl = normalized;
					}
					const keyToken =
						args.apiKey !== undefined && args.apiKey.trim() !== ""
							? await saveKey(args.apiKey, before.keyToken, ctx)
							: undefined;
					const clearAdmin = args.clearAdminKey === true;
					const adminToken =
						args.adminKey !== undefined && args.adminKey.trim() !== ""
							? await saveKey(args.adminKey, before.adminToken, ctx)
							: undefined;
					const nextAdmin = clearAdmin ? "" : adminToken;
					if (baseUrl === undefined && keyToken === undefined && adminToken === undefined && !clearAdmin)
						return before;
					await value.update(
						(config) => ({
							...config,
							...(baseUrl === undefined ? {} : { baseUrl }),
							...(keyToken === undefined ? {} : { keyToken }),
							...(nextAdmin === undefined ? {} : { adminToken: nextAdmin }),
							problem: "",
						}),
						ctx,
					);
					if (clearAdmin && before.adminToken !== "") {
						await secrets.remove({ thing: provider, token: before.adminToken }, ctx).catch(() => undefined);
					}
					return current();
				},
				refresh: (_args: Record<string, never>, ctx: Ctx<PiRoamPrincipal>) => refreshNow(ctx),
				override: async (
					{ model, override }: { readonly model: string; readonly override: ModelOverride | null },
					ctx: Ctx<PiRoamPrincipal>,
				) => {
					if (override !== null) {
						const checked = checkedOverride(override);
						if (checked === undefined) throw invalid("args", "litellm: the override is out of range.");
					}
					await value.update((config) => {
						const overrides = { ...config.overrides };
						if (override === null) delete overrides[model];
						else overrides[model] = override;
						return { ...config, overrides };
					}, ctx);
					return current();
				},
				definition: async ({ model }: { readonly model: string }): Promise<JsonValue> => {
					const config = current();
					const effective = effectiveModel(config, model);
					// No model: null answers "not offered here".
					return effective === undefined ? null : definitionOf(effective, config);
				},
				api: async ({ model }: { readonly model: string }): Promise<LitellmApi> =>
					apiOfModel(current(), model) ?? apiForModel(model),
				usage: (_args: Record<string, never>, ctx: Ctx<PiRoamPrincipal>) => usageNow(ctx),
				purge: async (_args: Record<string, never>, ctx: Ctx<PiRoamPrincipal>) => {
					const config = current();
					for (const token of [config.keyToken, config.adminToken]) {
						if (token !== "") {
							await secrets.remove({ thing: provider, token }, ctx).catch(() => undefined);
						}
					}
					return null;
				},
			};
		},
		{ untraced: true },
	);

	host.serve(GatewayModels, ({ provider }, self) => {
		const gateway = self.get(GatewayOf, { provider });
		const infos = self.derive([gateway.config], ([config]) =>
			effectiveModels(config).map((model) => infoOf(model, config)),
		);
		return { rows: modelRows(self, infos) };
	});

	thingServer(host, LitellmModels, {
		values: [GatewayConfigValue, PromptCacheValue],
		implement: ({ thing, self }) => {
			const value = GatewayConfigValue.at(self, thing);
			const promptCache = PromptCacheValue.at(self, thing);
			const secrets = self.get(Secrets, {});
			const rows = self.get(GatewayModels, { provider: thing as unknown as ThingId });
			return {
				info: self.derive(
					[value.value],
					([config]): ModelProviderInfo => ({
						providerType: LITELLM_TYPE,
						providerName: LITELLM_NAME,
						method: "api_key",
						status: config.keyToken !== "" ? "signedIn" : "signInAgain",
						catalog: { kind: "listed" },
					}),
				),
				// Read whole: a model list shows every model of its provider.
				models: self.list("models", rows.rows).value,
				modelsRefreshedAt: self.derive(
					[value.value],
					([config]): ModelsRefreshedAt =>
						config.refreshedAt > 0 ? { kind: "refreshed", at: config.refreshedAt as EpochMs } : { kind: "never" },
				),
				authorize: async ({ model }: { readonly model?: string }, ctx: Ctx<PiRoamPrincipal>) => {
					const config = value.value.value;
					if (config.keyToken === "") throw invalid("args", "litellm: this gateway has no API key yet.");
					let key: string;
					try {
						key = await withSecret(secrets, { thing, token: config.keyToken }, decode, ctx);
					} catch {
						throw invalid(
							"args",
							"litellm: the gateway's API key could not be read from Pi's vault; save it again.",
						);
					}
					if (key === "") throw invalid("args", "litellm: this gateway has no API key yet.");
					// Pi names no model for most requests. Its definition has the address its API takes: none is given here then,
					// as one would replace it, and be wrong for a model of another API.
					const api = model === undefined ? undefined : (apiOfModel(config, model) ?? "openai-completions");
					const baseUrl = api === undefined || config.baseUrl === "" ? undefined : baseUrlFor(api, config.baseUrl);
					return {
						auth: { apiKey: key, ...(baseUrl === undefined ? {} : { baseUrl }) },
						source: "API key",
					};
				},
				signInAgain: async () => {
					throw invalid("args", "litellm: change the gateway's key at Settings → This Pi → LiteLLM gateways.");
				},
				refreshModels: async (_args: Record<string, never>, ctx: Ctx<PiRoamPrincipal>) => {
					const gateway = await ctx.get(GatewayOf, { provider: thing as unknown as ThingId });
					const after = await gateway.refresh({}, ctx);
					if (after.problem !== "") throw invalid("args", `litellm: ${after.problem}`);
					return null;
				},
				promptCache: promptCache.value,
				setPromptCache: (change, ctx) => setPromptCache(promptCache, change, ctx),
			};
		},
		deleted: async (thing, ctx) => {
			const gateway = await ctx.get(GatewayOf, { provider: thing as unknown as ThingId });
			await gateway.purge({}, ctx);
		},
	});

	host.serve(
		GatewayAdmin,
		(_params, _principal, _admitted, self) => {
			const things = self.get(Things, {});
			const store = self.get(GatewayStoreOf, {});

			const gatewayOf = async (provider: ThingId, ctx: Ctx<PiRoamPrincipal>) =>
				await ctx.get(GatewayOf, { provider });

			const rowOf = async (provider: ThingId, name: string, ctx: Ctx<PiRoamPrincipal>): Promise<GatewayRow> => {
				const gateway = await gatewayOf(provider, ctx);
				const config = gateway.config.value;
				return {
					provider,
					name,
					baseUrl: config.baseUrl,
					hasKey: config.keyToken !== "",
					hasAdminKey: config.adminToken !== "",
					modelCount: effectiveModels(config).length,
					refreshedAt: config.refreshedAt,
					problem: config.problem,
				};
			};

			const listNow = async (ctx: Ctx<PiRoamPrincipal>): Promise<{ gateways: GatewayRow[] }> => {
				const gateways: GatewayRow[] = [];
				for (const provider of await store.ids({}, ctx)) {
					const name = await things.nameOf({ thing: provider as never }, ctx);
					if (name === null) continue;
					gateways.push(await rowOf(provider, name, ctx));
				}
				return { gateways };
			};

			const detailNow = async (provider: ThingId, ctx: Ctx<PiRoamPrincipal>): Promise<GatewayDetail> => {
				const gateway = await gatewayOf(provider, ctx);
				const config = gateway.config.value;
				const name = (await things.nameOf({ thing: provider as never }, ctx)) ?? "LiteLLM";
				return {
					provider,
					name,
					baseUrl: config.baseUrl,
					hasKey: config.keyToken !== "",
					hasAdminKey: config.adminToken !== "",
					refreshedAt: config.refreshedAt,
					problem: config.problem,
					promptCache: gateway.promptCache.value,
					models: config.catalog.map((model) => viewOf(model, config)),
				};
			};

			return {
				list: (_args: Record<string, never>, ctx: Ctx<PiRoamPrincipal>) => listNow(ctx),
				detail: ({ provider }: { readonly provider: ThingId }, ctx: Ctx<PiRoamPrincipal>) =>
					detailNow(provider, ctx),
				add: async (
					args: {
						readonly name: string;
						readonly baseUrl: string;
						readonly apiKey: string;
						readonly adminKey?: string;
					},
					ctx: Ctx<PiRoamPrincipal>,
				) => {
					const name = args.name.trim();
					if (name === "") throw invalid("args", "litellm: give the gateway a name.");
					const base = normalizeBaseUrl(args.baseUrl);
					if (base === undefined) throw invalid("args", "litellm: the address must be an http(s) URL.");
					const workspace = await things.pi({}, ctx);
					const made = await makeThing(
						things,
						LitellmModels,
						{ workspace, name, input: {}, by: { kind: "plugin", plugin: litellmPlugin.name } },
						ctx,
					);
					const provider = made.thing as unknown as ThingId;
					const gateway = await gatewayOf(provider, ctx);
					await gateway.configure(
						{
							baseUrl: base,
							apiKey: args.apiKey,
							...(args.adminKey === undefined ? {} : { adminKey: args.adminKey }),
						},
						ctx,
					);
					await gateway.refresh({}, ctx);
					await store.add({ provider }, ctx);
					return await detailNow(provider, ctx);
				},
				configure: async (args: { readonly provider: ThingId } & ConfigureArgs, ctx: Ctx<PiRoamPrincipal>) => {
					const gateway = await gatewayOf(args.provider, ctx);
					const { provider: _provider, ...rest } = args;
					await gateway.configure(rest, ctx);
					return await detailNow(args.provider, ctx);
				},
				refresh: async ({ provider }: { readonly provider: ThingId }, ctx: Ctx<PiRoamPrincipal>) => {
					const gateway = await gatewayOf(provider, ctx);
					await gateway.refresh({}, ctx);
					return await detailNow(provider, ctx);
				},
				override: async (
					args: { readonly provider: ThingId; readonly model: string; readonly override: ModelOverride | null },
					ctx: Ctx<PiRoamPrincipal>,
				) => {
					const gateway = await gatewayOf(args.provider, ctx);
					await gateway.override({ model: args.model, override: args.override }, ctx);
					return await detailNow(args.provider, ctx);
				},
				remove: async ({ provider }: { readonly provider: ThingId }, ctx: Ctx<PiRoamPrincipal>) => {
					await things.remove({ thing: provider as never }, ctx);
					await store.remove({ provider }, ctx);
					return await listNow(ctx);
				},
				setPromptCache: async (
					{ provider, change }: { readonly provider: ThingId; readonly change: PromptCacheChange },
					ctx: Ctx<PiRoamPrincipal>,
				) => (await gatewayOf(provider, ctx)).setPromptCache(change, ctx),
				usage: async ({ provider }: { readonly provider: ThingId }, ctx: Ctx<PiRoamPrincipal>) => {
					const gateway = await gatewayOf(provider, ctx);
					return await gateway.usage({}, ctx);
				},
			};
		},
		{ admit: admitOwner },
	);

	self.contribute(ModelDefinitions, [
		{
			kind: LitellmModels.name,
			definition: async (provider, model, ctx) => {
				const gateway = await ctx.get(GatewayOf, { provider: provider as never });
				const defined = await gateway.definition({ model }, ctx);
				return defined === null ? undefined : (defined as JsonValue);
			},
		},
	]);
});
