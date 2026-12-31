// What a model is set to on its way to LiteLLM, its thinking level first: a stand-in gateway lists models under a company's names, Pi's definitions of
// them go through the plugin's own request code, and the bodies that reach the gateway are read. The gateway has no
// admin key: its API key reads /model/info.

import assert from "node:assert/strict";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type Api, BACKGROUND_CONTEXT as context, type Model } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { modelInfo } from "@earendil-works/pi-roam/v1/server/providers";
import { owner, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { LitellmModels } from "../contract.ts";
import { GatewayAdmin, type GatewayDetail, GatewayOf } from "../own.ts";
import { litellmProvider } from "../worker.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The gateway's models: the name it lists, the model behind it, and what LiteLLM says of its thinking. */
const MODELS: readonly (readonly [string, string, Record<string, unknown>])[] = [
	["team-smart", "bedrock/eu.anthropic.claude-opus-4-7", { supports_reasoning: true }],
	["claude-opus-5-5", "vertex_ai/claude-opus-5-5@default", {}],
	["claude-haiku-4-5", "anthropic/claude-haiku-4-5-20251001", {}],
	["gpt-5.4", "openai/gpt-5.4", {}],
	["gpt-5.5", "azure/gpt-5.5", {}],
	[
		"house-model",
		"hosted_vllm/house-model",
		{ reasoning_effort_levels: ["none", "low", "high", "max"], supports_reasoning: true },
	],
	["nameless", "hosted_vllm/nameless", {}],
];

type Body = Record<string, unknown>;
type Sent = { readonly path: string; readonly body: Body; readonly headers: IncomingHttpHeaders };

let t: TestServer;
let stub: Server;
let detail: GatewayDetail;
let sent: Sent[] = [];

before(async () => {
	stub = createServer(async (request, response) => {
		const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
		const json = (status: number, body: unknown) => {
			response.writeHead(status, { "content-type": "application/json" });
			response.end(JSON.stringify(body));
		};
		if (request.method === "POST") {
			let text = "";
			for await (const chunk of request) text += chunk;
			sent.push({ path, body: JSON.parse(text) as Body, headers: request.headers });
			// What came is all this test reads: the call itself ends here.
			return json(400, { error: { message: "read" } });
		}
		if (request.headers.authorization !== "Bearer test-key") return json(401, { error: "bad key" });
		if (path === "/v1/models") return json(200, { data: MODELS.map(([id]) => ({ id })) });
		if (path === "/model/info")
			return json(200, {
				data: MODELS.map(([model_name, model, model_info]) => ({
					model_name,
					litellm_params: { model },
					model_info,
				})),
			});
		return json(404, { error: "nope" });
	});
	await new Promise<void>((resolve) => stub.listen(0, "127.0.0.1", resolve));
	t = await testServer({ plugins: [ROOT] }, context);
	const admin = await adminOf();
	// Pi seeds its vault thing a moment after the test server starts: a put waits for it.
	await new Promise((resolve) => setTimeout(resolve, 1_500));
	detail = await admin.add(
		{
			name: "LiteLLM",
			baseUrl: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`,
			apiKey: "test-key",
		},
		context,
	);
});

after(async () => {
	await t?.close(context);
	await new Promise<void>((resolve) => stub?.close(() => resolve()));
});

async function adminOf() {
	return (await t.client(await owner(t, context), context)).get(GatewayAdmin, {}, context);
}

async function definition(model: string): Promise<Model<Api>> {
	const gateway = await t.host.get(GatewayOf, { provider: detail.provider }, context);
	return (await gateway.definition({ model }, context)) as unknown as Model<Api>;
}

/** The levels Pi offers for `model`. */
const levels = async (model: string) => modelInfo(await definition(model)).thinkingLevels;

/** What reaches the gateway when `model` is asked at `level` (`undefined`: Off). */
async function request(model: string, level: string | undefined, content: unknown = "Hi"): Promise<Sent> {
	sent = [];
	const stream = litellmProvider().streamSimple(
		await definition(model),
		{ messages: [{ role: "user", content, timestamp: 1 }] } as never,
		{ apiKey: "test-key", maxRetries: 0, ...(level === undefined ? {} : { reasoning: level }) } as never,
	);
	await stream.result();
	assert.equal(sent.length, 1);
	return sent[0]!;
}

it("gives no address with the key when no model is named, so each model keeps its API's own", async () => {
	const { pi } = await t.host.root(async (ctx) => ({ pi: await (await ctx.get(Things, {})).pi({}, ctx) }), context);
	const auth = await t.host.root(async (ctx) => {
		const provider = await ctx.get(LitellmModels.contract, { workspace: pi, thing: detail.provider as never });
		return (await provider.authorize!({}, ctx)).auth;
	}, context);
	assert.equal(auth.apiKey, "test-key");
	assert.equal(auth.baseUrl, undefined);
});

it("sends a newer Claude its level as an effort, wherever it runs and whatever it is called", async () => {
	assert.deepEqual(await levels("team-smart"), ["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
	for (const [level, effort] of [
		["low", "low"],
		["high", "high"],
		["max", "max"],
	] as const) {
		const { path, body } = await request("team-smart", level);
		assert.equal(path, "/v1/messages");
		assert.equal(body.model, "team-smart");
		assert.equal((body.thinking as Body).type, "adaptive");
		assert.equal((body.thinking as Body).budget_tokens, undefined);
		assert.deepEqual(body.output_config, { effort });
	}
	assert.deepEqual((await request("team-smart", undefined)).body.thinking, { type: "disabled" });
	// One that always thinks has no Off.
	assert.deepEqual(await levels("claude-opus-5-5"), ["low", "medium", "high", "xhigh", "max"]);
	assert.deepEqual((await request("claude-opus-5-5", "medium")).body.output_config, { effort: "medium" });
});

it("sends an older Claude a budget of tokens that grows with the level", async () => {
	const budget = async (level: string) => {
		const { body } = await request("claude-haiku-4-5", level);
		assert.equal((body.thinking as Body).type, "enabled");
		assert.equal(body.output_config, undefined);
		return (body.thinking as { budget_tokens: number }).budget_tokens;
	};
	assert.ok((await budget("low")) < (await budget("high")));
});

it("sends the others reasoning_effort, with the levels the gateway or Pi's catalog names", async () => {
	assert.deepEqual(await levels("gpt-5.4"), ["off", "low", "medium", "high", "xhigh"]);
	const { path, body } = await request("gpt-5.4", "xhigh");
	assert.equal(path, "/v1/chat/completions");
	assert.equal(body.reasoning_effort, "xhigh");
	assert.equal((await request("gpt-5.4", undefined)).body.reasoning_effort, "none");
	// The same family on Azure has no Off.
	assert.ok(!(await levels("gpt-5.5")).includes("off"));
	assert.deepEqual(await levels("house-model"), ["off", "low", "high", "max"]);
	assert.equal((await request("house-model", "max")).body.reasoning_effort, "max");
});

it("sends a level for a model nobody knows once a person turned its thinking on, through each API", async () => {
	const admin = await adminOf();
	assert.deepEqual(await levels("nameless"), ["off"]);
	assert.equal((await request("nameless", "high")).body.reasoning_effort, undefined);
	const args = { provider: detail.provider, model: "nameless" };
	await admin.override({ ...args, override: { reasoning: true } }, context);
	assert.deepEqual(await levels("nameless"), ["off", "minimal", "low", "medium", "high"]);
	assert.equal((await request("nameless", "high")).body.reasoning_effort, "high");
	await admin.override({ ...args, override: { reasoning: true, api: "openai-responses" } }, context);
	const { path, body } = await request("nameless", "low");
	assert.equal(path, "/v1/responses");
	assert.equal((body.reasoning as Body).effort, "low");
	await admin.override(
		{ provider: detail.provider, model: "team-smart", override: { api: "openai-completions" } },
		context,
	);
	assert.equal((await request("team-smart", "xhigh")).body.reasoning_effort, "xhigh");
});

it("sends pictures, extra fields, headers and only the levels a person set for a model", async () => {
	const admin = await adminOf();
	const args = { provider: detail.provider, model: "nameless" };
	const picture = [
		{ type: "text", text: "What is this?" },
		{ type: "image", data: "aGk=", mimeType: "image/png" },
	];
	await admin.override({ ...args, override: { reasoning: true } }, context);
	assert.doesNotMatch(JSON.stringify((await request("nameless", "high", picture)).body), /aGk=/);
	const override = {
		reasoning: true,
		images: true,
		levels: ["low", "max"],
		fields: { temperature: 0.2, guardrails: ["pii"] },
		headers: { "x-litellm-tags": "pi" },
		compat: { maxTokensField: "max_tokens" as const },
	};
	await admin.override({ ...args, override }, context);
	assert.deepEqual(await levels("nameless"), ["low", "max"]);
	const { body, headers } = await request("nameless", "max", picture);
	assert.match(JSON.stringify(body.messages), /aGk=/);
	assert.equal(body.reasoning_effort, "max");
	assert.equal(body.temperature, 0.2);
	assert.deepEqual(body.guardrails, ["pii"]);
	assert.equal(headers["x-litellm-tags"], "pi");
	assert.equal(headers.authorization, "Bearer test-key");
	assert.equal(body.max_completion_tokens, undefined);
	await assert.rejects(admin.override({ ...args, override: { fields: { model: "other" } } }, context), /out of range/);
});

it("marks what a Claude may cache on Chat Completions too", async () => {
	const admin = await adminOf();
	const args = { provider: detail.provider, model: "claude-haiku-4-5" };
	await admin.override({ ...args, override: { api: "openai-completions" } }, context);
	const { path, body } = await request("claude-haiku-4-5", undefined);
	assert.equal(path, "/v1/chat/completions");
	assert.match(JSON.stringify(body.messages), /"cache_control":\{"type":"ephemeral"/);
	assert.equal((await definition("claude-haiku-4-5")).promptCache?.short, 300);
	await admin.override({ ...args, override: null }, context);
});

it("keeps the gateway's prompt cache setting", async () => {
	const admin = await adminOf();
	const { provider } = detail;
	await admin.setPromptCache({ provider, change: { retention: "long" } }, context);
	assert.equal((await admin.detail({ provider }, context)).promptCache.retention, "long");
});
