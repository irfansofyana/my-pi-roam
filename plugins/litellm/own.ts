// The LiteLLM plugin's own names: the shapes its settings objects take and answer (the admin object the page holds, the
// per-gateway object the server shares), and the index of the gateway things it made. Not a contract other plugins use.

import {
	arr,
	bool,
	lit,
	method,
	nul,
	num,
	obj,
	opt,
	Server,
	type Static,
	str,
	ThingId,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { PromptCache, PromptCacheChange } from "@earendil-works/pi-roam/v1/providers";
import { CostTier, GatewayConfig, LitellmApi, ModelCost, ModelOverride } from "./contract.ts";
import { litellmPlugin } from "./plugin.ts";

/** One gateway as the settings list shows it. */
export const GatewayRow = obj({
	provider: ThingId,
	name: str(),
	baseUrl: str(),
	hasKey: bool(),
	hasAdminKey: bool(),
	modelCount: num(),
	refreshedAt: num(),
	problem: str(),
});

/** One gateway as the settings list shows it (see `GatewayRow`). */
export type GatewayRow = Static<typeof GatewayRow>;

/** The gateway list (see `GatewayRow`). */
export const GatewayList = obj({ gateways: arr(GatewayRow) });

/** The gateway list (see `GatewayList`). */
export type GatewayList = Static<typeof GatewayList>;

/** One model as Settings shows it: its effective fields, the API inferred from its name, and whether a person overrode it. */
export const ModelView = obj({
	id: str(),
	name: str(),
	api: LitellmApi,
	inferred: LitellmApi,
	reasoning: bool(),
	/** The levels it is offered at once it thinks, Off among them. */
	levels: arr(str()),
	adaptiveThinking: bool(),
	images: bool(),
	contextWindow: num(),
	maxTokens: num(),
	cost: ModelCost,
	costTiers: arr(CostTier),
	/** False: it calls no tools. */
	tools: bool(),
	/** Whether the gateway also serves it at `/v1/responses`. */
	responses: bool(),
	/** The day its provider retires it (ISO; "": none known). */
	retires: str(),
	hidden: bool(),
	overridden: bool(),
	override: union([ModelOverride, nul()]),
});

/** One model as Settings shows it (see `ModelView`). */
export type ModelView = Static<typeof ModelView>;

/** One gateway in full, as its sheet in Settings shows it. */
export const GatewayDetail = obj({
	provider: ThingId,
	name: str(),
	baseUrl: str(),
	hasKey: bool(),
	hasAdminKey: bool(),
	refreshedAt: num(),
	problem: str(),
	promptCache: PromptCache,
	models: arr(ModelView),
});

/** One gateway in full (see `GatewayDetail`). */
export type GatewayDetail = Static<typeof GatewayDetail>;

/** What `/key/info` read of the gateway's key: its spend and budget (with the admin key), or why not. */
export const UsageAnswer = union([
	obj({ kind: lit("ok"), spend: num(), maxBudget: opt(num()), budgetResetAt: opt(str()) }),
	obj({ kind: lit("noAdminKey") }),
	obj({ kind: lit("failed"), why: str() }),
]);

/** What `/key/info` read (see `UsageAnswer`). */
export type UsageAnswer = Static<typeof UsageAnswer>;

/** The fields of a gateway's settings `configure` takes: each one given changes that field. */
const CONFIGURE_FIELDS = {
	baseUrl: opt(str({ max: 2_000 })),
	apiKey: opt(str({ max: 4_096 })),
	adminKey: opt(str({ max: 4_096 })),
	clearAdminKey: opt(bool()),
};

/** The gateway's settings as `configure` takes them (see `CONFIGURE_FIELDS`). */
export const ConfigureArgs = obj(CONFIGURE_FIELDS);

/** The gateway's settings (see `ConfigureArgs`). */
export type ConfigureArgs = Static<typeof ConfigureArgs>;

/** The index of the gateway things the plugin made, in the order they were added. */
export const GatewayIndex = obj({ items: arr(obj({ provider: ThingId })) });

/** The index of the gateway things (see `GatewayIndex`). */
export type GatewayIndex = Static<typeof GatewayIndex>;

/** One gateway's configuration and what the server does with it. Server code only. */
export const GatewayOf = litellmPlugin.local("gateway", {
	version: 3,
	params: { provider: ThingId },
	members: {
		config: GatewayConfig,
		promptCache: PromptCache,
		setPromptCache: method(PromptCacheChange, PromptCache),
		configure: method(ConfigureArgs, GatewayConfig),
		refresh: method(obj({}), GatewayConfig),
		override: method(obj({ model: str(), override: union([ModelOverride, nul()]) }), GatewayConfig),
		definition: method(obj({ model: str() }), unknown()),
		api: method(obj({ model: str() }), LitellmApi),
		usage: method(obj({}), UsageAnswer),
		purge: method(obj({}), nul()),
	},
});

/** The owners' gateway settings: the gateway list, adding and configuring one, refreshing it, per-model overrides, usage. */
export const GatewayAdmin = litellmPlugin.remote("admin", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		list: method(obj({}), GatewayList),
		detail: method(obj({ provider: ThingId }), GatewayDetail),
		add: method(
			obj({
				name: str({ max: 200 }),
				baseUrl: str({ max: 2_000 }),
				apiKey: str({ max: 4_096 }),
				adminKey: opt(str({ max: 4_096 })),
			}),
			GatewayDetail,
		),
		configure: method(obj({ provider: ThingId, ...CONFIGURE_FIELDS }), GatewayDetail),
		refresh: method(obj({ provider: ThingId }), GatewayDetail),
		override: method(
			obj({ provider: ThingId, model: str(), override: union([ModelOverride, nul()]) }),
			GatewayDetail,
		),
		remove: method(obj({ provider: ThingId }), GatewayList),
		setPromptCache: method(obj({ provider: ThingId, change: PromptCacheChange }), PromptCache),
		usage: method(obj({ provider: ThingId }), UsageAnswer),
	},
});
