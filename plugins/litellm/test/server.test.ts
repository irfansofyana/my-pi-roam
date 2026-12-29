// The gateway settings against a stub LiteLLM gateway on localhost: adding a gateway lists its models (facts from
// /model/info, the API inferred from each model's name), authorize gives the key and the address its model's API takes,
// /key/info with the admin key reads the key's spend, overrides stay across a refresh, and Remove leaves none.

import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { GatewayAdmin, GatewayOf } from "../own.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let stub: Server;
let origin = "";

before(async () => {
	stub = createServer((request, response) => {
		const url = new URL(request.url ?? "/", "http://127.0.0.1");
		const auth = request.headers.authorization ?? "";
		const json = (status: number, body: unknown) => {
			response.writeHead(status, { "content-type": "application/json" });
			response.end(JSON.stringify(body));
		};
		if (url.pathname === "/v1/models") {
			if (auth !== "Bearer test-key") return json(401, { error: "bad key" });
			return json(200, {
				data: [{ id: "claude-sonnet-4-5" }, { id: "gpt-4o" }, { id: "text-embedding-3-small" }],
			});
		}
		if (url.pathname === "/model/info") {
			if (auth !== "Bearer admin-key") return json(401, { error: "admin only" });
			return json(200, {
				data: [
					{
						model_name: "claude-sonnet-4-5",
						litellm_params: { model: "anthropic/claude-sonnet-4-5" },
						model_info: {
							input_cost_per_token: 0.000003,
							output_cost_per_token: 0.000015,
							max_input_tokens: 200000,
							max_tokens: 64000,
							supports_vision: true,
						},
					},
				],
			});
		}
		if (url.pathname === "/key/info") {
			if (auth !== "Bearer admin-key") return json(401, { error: "admin only" });
			if (url.searchParams.get("key") !== "test-key") return json(404, { error: "no key" });
			return json(200, {
				key: "test-key",
				info: { spend: 1.25, max_budget: 10, budget_reset_at: "2026-01-01T00:00:00Z" },
			});
		}
		return json(404, { error: "nope" });
	});
	await new Promise<void>((resolve) => stub.listen(0, "127.0.0.1", resolve));
	origin = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;
	t = await testServer({ plugins: [ROOT] }, context);
});

after(async () => {
	await t?.close(context);
	await new Promise<void>((resolve) => stub?.close(() => resolve()));
});

it("adds a gateway, lists its models, authorizes by API, reads usage, keeps overrides and removes it", async () => {
	const principal = await owner(t, context);
	const client = await t.client(principal, context);
	const admin = await client.get(GatewayAdmin, {}, context);
	// Pi seeds its vault thing a moment after the test server starts: a put waits for it.
	await new Promise((resolve) => setTimeout(resolve, 1_500));

	const detail = await admin.add(
		{ name: "LiteLLM stg", baseUrl: `${origin}/v1/`, apiKey: "test-key", adminKey: "admin-key" },
		context,
	);
	assert.equal(detail.name, "LiteLLM stg");
	assert.equal(detail.baseUrl, origin);
	assert.equal(detail.problem, "");
	assert.equal(detail.hasKey, true);
	assert.equal(detail.hasAdminKey, true);
	assert.deepEqual(
		detail.models.map((model) => model.id),
		["claude-sonnet-4-5", "gpt-4o"],
	);
	const claude = detail.models.find((model) => model.id === "claude-sonnet-4-5")!;
	assert.equal(claude.api, "anthropic-messages");
	assert.equal(claude.inferred, "anthropic-messages");
	assert.equal(claude.contextWindow, 200000);
	assert.equal(claude.maxTokens, 64000);
	assert.deepEqual(claude.cost, { input: 3, output: 15, cacheRead: 0, cacheWrite: 0 });
	const gpt = detail.models.find((model) => model.id === "gpt-4o")!;
	assert.equal(gpt.api, "openai-completions");

	const list = await admin.list({}, context);
	assert.equal(list.gateways.length, 1);
	assert.equal(list.gateways[0]?.name, "LiteLLM stg");
	assert.equal(list.gateways[0]?.modelCount, 2);

	const gateway = await t.host.get(GatewayOf, { provider: detail.provider }, context);
	const claudeDefinition = (await gateway.definition({ model: "claude-sonnet-4-5" }, context)) as Record<
		string,
		unknown
	>;
	assert.equal(claudeDefinition.api, "anthropic-messages");
	assert.equal(claudeDefinition.baseUrl, origin);
	assert.equal(claudeDefinition.provider, "litellm");
	const gptDefinition = (await gateway.definition({ model: "gpt-4o" }, context)) as Record<string, unknown>;
	assert.equal(gptDefinition.api, "openai-completions");
	assert.equal(gptDefinition.baseUrl, `${origin}/v1`);
	assert.equal(await gateway.definition({ model: "text-embedding-3-small" }, context), null);

	const usage = await admin.usage({ provider: detail.provider }, context);
	assert.deepEqual(usage, {
		kind: "ok",
		spend: 1.25,
		maxBudget: 10,
		budgetResetAt: "2026-01-01T00:00:00Z",
	});

	const overridden = await admin.override(
		{
			provider: detail.provider,
			model: "gpt-4o",
			override: { api: "openai-responses", cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 } },
		},
		context,
	);
	const gptOverride = overridden.models.find((model) => model.id === "gpt-4o")!;
	assert.equal(gptOverride.api, "openai-responses");
	assert.equal(gptOverride.inferred, "openai-completions");
	assert.equal(gptOverride.cost.input, 1);
	const gptAfter = (await gateway.definition({ model: "gpt-4o" }, context)) as Record<string, unknown>;
	assert.equal(gptAfter.api, "openai-responses");
	assert.equal(gptAfter.baseUrl, `${origin}/v1`);
	assert.deepEqual(gptAfter.cost, { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 });

	const refreshed = await admin.refresh({ provider: detail.provider }, context);
	const kept = refreshed.models.find((model) => model.id === "gpt-4o")!;
	assert.equal(kept.api, "openai-responses");
	assert.equal(kept.override?.api, "openai-responses");
	assert.ok(refreshed.refreshedAt > 0);

	const limited = await admin.override(
		{
			provider: detail.provider,
			model: "gpt-4o",
			override: { contextWindow: 32_000, maxTokens: 4_096, reasoning: true, name: "GPT-4o (proxy)" },
		},
		context,
	);
	const limitedGpt = limited.models.find((model) => model.id === "gpt-4o")!;
	assert.equal(limitedGpt.contextWindow, 32_000);
	assert.equal(limitedGpt.maxTokens, 4_096);
	assert.equal(limitedGpt.reasoning, true);
	assert.equal(limitedGpt.name, "GPT-4o (proxy)");
	const limitedDefinition = (await gateway.definition({ model: "gpt-4o" }, context)) as Record<string, unknown>;
	assert.equal(limitedDefinition.contextWindow, 32_000);
	assert.equal(limitedDefinition.maxTokens, 4_096);

	const removed = await admin.remove({ provider: detail.provider }, context);
	assert.equal(removed.gateways.length, 0);
});

it("keeps a non-owner out of the gateway settings", async () => {
	const someone = await person(t, { name: "Someone" }, context);
	const client = await t.client(someone, context);
	await assert.rejects(client.get(GatewayAdmin, {}, context), /forbidden|owner|not allowed|denied/i);
});
