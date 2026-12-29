// The LiteLLM plugin on a session's worker: the gateway kind (`litellm.models`) and a provider that sends each request
// through pi-ai's code of its model's API (openai-completions, anthropic-messages, openai-responses). It watches what
// LiteLLM says of the call, its response headers and streamed events: a cost the gateway reports replaces the catalog
// estimate on the final message's usage (usage.cost.total, totalFromProvider true).

import { type Api, defineFacet, type Model, type Provider } from "@earendil-works/pi-roam/v1";
import {
	type AssistantMessage,
	type AssistantMessageEventStream,
	anthropicMessagesApi,
	openAICompletionsApi,
	openAIResponsesApi,
	type ProviderStreams,
} from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { LITELLM_APIS, LITELLM_NAME, LITELLM_TYPE, type LitellmApi, LitellmModels } from "./contract.ts";
import { headerFacts, streamCostOf } from "./gateway.ts";

/** pi-ai's request code of each API a LiteLLM model may speak. */
const FACTORIES: Record<LitellmApi, () => ProviderStreams> = {
	"openai-completions": openAICompletionsApi,
	"anthropic-messages": anthropicMessagesApi,
	"openai-responses": openAIResponsesApi,
};

/** What the gateway told of one call while it ran: its cost (USD), when it reported one. */
type Seen = { cost?: number };

/**
 * `options` with our own `onResponse` and `onProviderStreamEvent` wrapped in front of the ones it had: the headers'
 * `x-litellm-response-cost` (trusted only above 0: on a stream it is 0, written before the stream is consumed) and an
 * in-stream cost (`usage.response_cost`, when the gateway has litellm.include_cost_in_streaming_usage on).
 */
function watched(options: unknown, seen: Seen): unknown {
	const current = (options ?? {}) as Record<string, unknown>;
	const previousResponse = current.onResponse;
	const previousEvent = current.onProviderStreamEvent;
	return {
		...current,
		onResponse: async (response: { status?: number; headers?: Record<string, string> }, model: unknown) => {
			const facts = headerFacts(response?.headers);
			if (facts.cost !== undefined && facts.cost > 0) seen.cost = facts.cost;
			if (typeof previousResponse === "function")
				await (previousResponse as (r: unknown, m: unknown) => unknown)(response, model);
		},
		onProviderStreamEvent: async (data: unknown, model: unknown) => {
			const cost = streamCostOf(data);
			if (cost !== undefined) seen.cost = cost;
			if (typeof previousEvent === "function")
				await (previousEvent as (d: unknown, m: unknown) => unknown)(data, model);
		},
	};
}

/** The gateway's reported cost onto `message`'s usage, when it reported one. */
function patchUsage(message: AssistantMessage | undefined, seen: Seen): void {
	if (message === undefined || seen.cost === undefined) return;
	const cost = message.usage?.cost;
	if (cost === undefined) return;
	cost.total = seen.cost;
	cost.totalFromProvider = true;
}

/** `inner` as the harness reads it, with the final message's usage patched as the events go by. */
function captured(inner: AssistantMessageEventStream, seen: Seen): AssistantMessageEventStream {
	const out = {
		[Symbol.asyncIterator]() {
			const iterator = inner[Symbol.asyncIterator]();
			return {
				async next() {
					const step = await iterator.next();
					if (step.done !== true) {
						const event = step.value as { type?: string; message?: AssistantMessage; error?: AssistantMessage };
						if (event.type === "done") patchUsage(event.message, seen);
						else if (event.type === "error") patchUsage(event.error, seen);
					}
					return step;
				},
				async return(value?: unknown) {
					if (iterator.return !== undefined) await iterator.return(value);
					return { done: true as const, value };
				},
				async throw(error?: unknown) {
					if (iterator.throw !== undefined) return await iterator.throw(error);
					throw error;
				},
			};
		},
		async result() {
			const message = await inner.result();
			patchUsage(message, seen);
			return message;
		},
	};
	return out as unknown as AssistantMessageEventStream;
}

/** The LiteLLM kind's request code: each request through the code of its model's API, cost watched. */
export function litellmProvider(): Provider {
	const made = new Map<string, ProviderStreams>();
	const streams = (api: Api): ProviderStreams => {
		let found = made.get(api);
		if (found === undefined) {
			const factory = FACTORIES[api as LitellmApi];
			if (factory === undefined) throw new Error(`litellm: no request code for the API ${api}`);
			found = factory();
			made.set(api, found);
		}
		return found;
	};
	return {
		id: LITELLM_TYPE,
		name: LITELLM_NAME,
		auth: { apiKey: { name: "API key", resolve: async () => undefined } },
		chatApis: LITELLM_APIS,
		getModels: () => [],
		stream: (model: Model<Api>, context, options) => {
			const seen: Seen = {};
			const inner = streams(model.api).stream(model, context, watched(options, seen) as never);
			return captured(inner, seen);
		},
		streamSimple: (model: Model<Api>, context, options) => {
			const seen: Seen = {};
			const inner = streams(model.api).streamSimple(model, context, watched(options, seen) as never);
			return captured(inner, seen);
		},
	};
}

export default defineFacet((_host, self) => {
	thingHarness(self, LitellmModels);
	self.contribute(ModelProviderCode, [{ kind: LitellmModels.name, load: async () => litellmProvider() }]);
});
