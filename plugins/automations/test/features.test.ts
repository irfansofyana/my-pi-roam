// Batch 1 feature paths on a real test Pi: webhook auth/filter/dedupe/rate limits, coalesced webhook windows,
// per-place pause, agent expiry and clearing expiry when a person edits, scheduler claim, and lost-report cleanup.

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { person, type TestServer, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { AutomationKind, PlaceSwitchesKind, type Settings } from "../contract.ts";
import { HOOK_BASE, type StoredAutomation } from "../own.ts";
import { reconcile } from "../runner.ts";
import { AutomationStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
process.env.AUTOMATIONS_NOTIFY = "0";
process.env.AUTOMATIONS_POLL_MS = "60000";

function webhookSettings(overrides: Partial<Settings> = {}): Settings {
	return {
		description: "Webhook check",
		trigger: {
			kind: "webhook",
			auth: "token",
			filters: [],
			dedupeKey: "{{headers.x-delivery}}",
		},
		prompt: "Handle {{event.body.action}}",
		target: {
			mode: "new_session",
			session: "" as never,
			model: null,
			tools: "standard",
			guardrail: "ask",
			title: "",
			delivery: "followUp",
		},
		limits: { catchUpHours: 6, perHour: 1 },
		...overrides,
	} as Settings;
}

/** The test Pi's vault can still be starting on a busy machine; the vault error itself says it is worth a retry. */
async function newSecretFor(ref: {
	readonly newSecret?: (args: object, ctx: typeof context) => Promise<{ secret: string }>;
}): Promise<{ secret: string }> {
	for (let attempt = 0; ; attempt += 1) {
		try {
			return await ref.newSecret!({}, context);
		} catch (error) {
			if (attempt >= 5 || (error as { code?: string }).code !== "pi.secrets.vault-failed") throw error;
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
	}
}

const hookUrl = (thing: string) => {
	const base = HOOK_BASE.startsWith("/") ? HOOK_BASE : `/${HOOK_BASE}`;
	return `http://127.0.0.1:${t.port}${base}/${thing}`;
};

let t: TestServer;
before(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
	// Let the test server finish its first plugin start/apply before the secret vault contract is used.
	await new Promise((resolve) => setTimeout(resolve, 80));
});
after(async () => {
	await t?.close(context);
});

describe("automations features", () => {
	it("handles webhook auth, filters, dedupe and per-hour rate limits on the real route", async () => {
		const store = await thingsStore(t.host, context);
		const ann = await person(t, { name: "Webhook Ann", in: [store.pi], role: "editor" }, context);
		const client = await t.client(ann, context);
		const thing = await store.make(
			{
				kind: AutomationKind.name,
				name: "Hooked",
				workspace: store.pi,
				input: {
					settings: webhookSettings({
						trigger: {
							kind: "webhook",
							auth: "token",
							filters: [{ path: "body.action", in: ["opened", "reopened"] }],
							dedupeKey: "{{headers.x-delivery}}",
						},
					}),
				},
				by: { kind: "system", as: "owner" },
			},
			context,
		);
		const ref = await client.get(AutomationKind.contract, { workspace: store.pi, thing }, context);
		const { secret } = await newSecretFor(ref);
		await ref.switchOn!({ on: true }, context);
		await until(ref.enabled!, (on) => on, context);
		const url = hookUrl(thing);
		const headers = { authorization: `Bearer ${secret}`, "content-type": "application/json", "x-delivery": "d1" };

		const wrong = await fetch(url, {
			method: "POST",
			headers: { ...headers, authorization: "Bearer wrong" },
			body: JSON.stringify({ action: "opened" }),
		});
		assert.equal(wrong.status, 401);

		const filtered = await fetch(url, {
			method: "POST",
			headers: { ...headers, "x-delivery": "d-filtered" },
			body: JSON.stringify({ action: "closed" }),
		});
		assert.equal(filtered.status, 202);
		assert.equal((await filtered.json()).filtered, true);

		const accepted = await fetch(url, { method: "POST", headers, body: JSON.stringify({ action: "opened" }) });
		assert.equal(accepted.status, 202);
		assert.equal((await accepted.json()).accepted, true);

		const duplicate = await fetch(url, { method: "POST", headers, body: JSON.stringify({ action: "opened" }) });
		assert.equal(duplicate.status, 200);
		assert.equal((await duplicate.json()).duplicate, true);

		const limited = await fetch(url, {
			method: "POST",
			headers: { ...headers, "x-delivery": "d2" },
			body: JSON.stringify({ action: "opened" }),
		});
		assert.equal(limited.status, 429);
	});

	it("verifies HMAC-SHA256 and Standard Webhooks routes", async () => {
		const store = await thingsStore(t.host, context);
		const ann = await person(t, { name: "Sign Ann", in: [store.pi], role: "editor" }, context);
		const client = await t.client(ann, context);
		const hmacThing = await store.make(
			{
				kind: AutomationKind.name,
				name: "Signed",
				workspace: store.pi,
				input: { settings: webhookSettings({ trigger: { kind: "webhook", auth: "hmac-sha256", filters: [] } }) },
				by: { kind: "system", as: "owner" },
			},
			context,
		);
		const hmacRef = await client.get(AutomationKind.contract, { workspace: store.pi, thing: hmacThing }, context);
		const { secret: hmacSecret } = await newSecretFor(hmacRef);
		await hmacRef.switchOn!({ on: true }, context);
		await until(hmacRef.enabled!, (on) => on, context);
		const body = JSON.stringify({ action: "opened" });
		const good = `sha256=${createHmac("sha256", hmacSecret).update(body).digest("hex")}`;
		const signed = await fetch(hookUrl(hmacThing), {
			method: "POST",
			headers: { "content-type": "application/json", "x-hub-signature-256": good },
			body,
		});
		assert.equal(signed.status, 202);
		const bad = await fetch(hookUrl(hmacThing), {
			method: "POST",
			headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=deadbeef" },
			body,
		});
		assert.equal(bad.status, 401);

		const standardThing = await store.make(
			{
				kind: AutomationKind.name,
				name: "Standard signed",
				workspace: store.pi,
				input: {
					settings: webhookSettings({ trigger: { kind: "webhook", auth: "standard-webhooks", filters: [] } }),
				},
				by: { kind: "system", as: "owner" },
			},
			context,
		);
		const standardRef = await client.get(
			AutomationKind.contract,
			{ workspace: store.pi, thing: standardThing },
			context,
		);
		const { secret: standardSecret } = await newSecretFor(standardRef);
		await standardRef.switchOn!({ on: true }, context);
		await until(standardRef.enabled!, (on) => on, context);
		const id = "msg_1";
		const timestamp = String(Math.floor(Date.now() / 1000));
		const signature = createHmac("sha256", Buffer.from(standardSecret))
			.update(`${id}.${timestamp}.${body}`)
			.digest("base64");
		const standard = await fetch(hookUrl(standardThing), {
			method: "POST",
			headers: {
				"content-type": "application/json",
				"webhook-id": id,
				"webhook-timestamp": timestamp,
				"webhook-signature": `v1,${signature}`,
			},
			body,
		});
		assert.equal(standard.status, 202);
	});

	it("coalesces matching webhook events and runs once with the latest payload", async () => {
		const store = await thingsStore(t.host, context);
		const ann = await person(t, { name: "Coalesce Ann", in: [store.pi], role: "editor" }, context);
		const client = await t.client(ann, context);
		const thing = await store.make(
			{
				kind: AutomationKind.name,
				name: "Coalesced",
				workspace: store.pi,
				input: {
					settings: webhookSettings({
						trigger: {
							kind: "webhook",
							auth: "token",
							filters: [],
							coalesceKey: "{{body.group}}",
							coalesceSeconds: 10,
						},
						limits: { catchUpHours: 6, perHour: 10 },
					}),
				},
				by: { kind: "system", as: "owner" },
			},
			context,
		);
		const ref = await client.get(AutomationKind.contract, { workspace: store.pi, thing }, context);
		const { secret } = await newSecretFor(ref);
		await ref.switchOn!({ on: true }, context);
		await until(ref.enabled!, (on) => on, context);
		const url = hookUrl(thing);
		const headers = { authorization: `Bearer ${secret}`, "content-type": "application/json" };
		for (const value of [1, 2]) {
			const response = await fetch(url, {
				method: "POST",
				headers,
				body: JSON.stringify({ group: "g1", value }),
			});
			assert.equal(response.status, 202);
			const answer = await response.json();
			assert.equal(answer.coalesced, true);
		}
		await t.host.root(async (root) => {
			const control = await root.get(AutomationStore, {});
			try {
				const beforeFlush = await control.runsFor({ automation: thing as never, limit: 10 }, root);
				assert.equal(beforeFlush.length, 0);
				const flushed = await control.flushCoalesced({ now: (Date.now() + 11_000) as never, limit: 10 }, root);
				assert.equal(flushed.length, 1);
				const messages = (await control.pending({ limit: 50 }, root)).filter(
					(message) => message.automation === (thing as never),
				);
				assert.equal(messages.length, 1);
				assert.match(messages[0]!.text, /"value":\s*2/);
			} finally {
				(control as { release?: () => void }).release?.();
			}
		}, context);
	});

	it("pauses a place through its switch thing and expires dated recurring automations", async () => {
		const store = await thingsStore(t.host, context);
		const ann = await person(t, { name: "Admin Ann", in: [store.pi], role: "admin" }, context);
		const pauseThing = await store.make(
			{
				kind: PlaceSwitchesKind.name,
				name: "Place pause",
				workspace: store.pi,
				input: { paused: true },
				by: { kind: "system", as: "owner" },
			},
			context,
		);
		assert.ok(pauseThing);
		await t.host.root(async (root) => {
			const control = await root.get(AutomationStore, {});
			try {
				assert.equal(await control.isPaused({ workspace: store.pi }, root), true);
				await control.setPlacePaused({ workspace: store.pi, paused: false }, root);
				assert.equal(await control.isPaused({ workspace: store.pi }, root), false);
			} finally {
				(control as { release?: () => void }).release?.();
			}
		}, context);

		const thing = await store.make(
			{
				kind: AutomationKind.name,
				name: "Agent-made",
				workspace: store.pi,
				input: {
					settings: {
						...webhookSettings({ trigger: { kind: "schedule", rule: { kind: "interval", minutes: 60 } } }),
						prompt: "Ping",
					},
				},
				by: { kind: "system", as: "owner" },
			},
			context,
		);
		await t.host.root(async (root) => {
			const control = await root.get(AutomationStore, {});
			try {
				const row = (await control.get({ automation: thing as never }, root)) as StoredAutomation | null;
				assert.ok(row);
				await control.switchOn(
					{ automation: thing as never, on: true, off: "", expiresAt: (Date.now() - 1) as never },
					root,
				);
				assert.equal(await control.expire({ now: Date.now() as never }, root), 1);
				const expired = (await control.get({ automation: thing as never }, root)) as StoredAutomation | null;
				assert.equal(expired?.enabled, false);
				assert.equal(expired?.off, "expired");
			} finally {
				(control as { release?: () => void }).release?.();
			}
		}, context);

		// A person editing clears an agent-set expiry.
		const client = await t.client(ann, context);
		const ref = await client.get(AutomationKind.contract, { workspace: store.pi, thing }, context);
		await t.host.root(async (root) => {
			const control = await root.get(AutomationStore, {});
			try {
				await control.change(
					{
						automation: thing as never,
						settings: ref.settings!.value,
						actsAs: { kind: "person", person: ann.person },
					},
					root,
				);
				await control.switchOn(
					{ automation: thing as never, on: true, off: "", expiresAt: (Date.now() + 86_400_000) as never },
					root,
				);
			} finally {
				(control as { release?: () => void }).release?.();
			}
		}, context);
		await ref.change!({ prompt: "Ping edited" }, context);
		await until(ref.status!, (status) => status.expiresAt === 0, context);
	});

	it("reconciles a running run whose worker report was lost", async () => {
		const store = await thingsStore(t.host, context);
		const thing = await store.make(
			{
				kind: AutomationKind.name,
				name: "Lost report",
				workspace: store.pi,
				input: { settings: webhookSettings() },
				by: { kind: "system", as: "owner" },
			},
			context,
		);
		await t.host.root(async (root) => {
			const control = await root.get(AutomationStore, {});
			try {
				const run = await control.startManual({ automation: thing as never }, root);
				await control.markDelivered({ automation: thing as never, run: run.run, session: "" as never }, root);
				const later = Date.now() + 20 * 60_000;
				const stale = await control.staleRuns({ before: later as never, limit: 10 }, root);
				assert.equal(
					stale.some((each) => each.run === run.run),
					true,
				);
				await reconcile(control, root, later);
				const runs = await control.runsFor({ automation: thing as never, limit: 10 }, root);
				const found = runs.find((each) => each.run === run.run);
				assert.equal(found?.status, "failed");
				assert.equal(found?.reason, "lost_report");
			} finally {
				(control as { release?: () => void }).release?.();
			}
		}, context);
	});

	it("claims a due scheduled slot into a pending run", async () => {
		const store = await thingsStore(t.host, context);
		// Far enough ahead to be still to come when it is switched on, however slow the machine.
		const at = Date.now() + 60 * 60_000;
		const thing = await store.make(
			{
				kind: AutomationKind.name,
				name: "Due now",
				workspace: store.pi,
				input: {
					settings: {
						...webhookSettings({ trigger: { kind: "schedule", rule: { kind: "interval", minutes: 60 } } }),
						prompt: "Run this",
						trigger: {
							kind: "schedule",
							rule: { kind: "once", at: new Date(at).toISOString() },
						},
					},
				},
				by: { kind: "system", as: "owner" },
			},
			context,
		);
		await t.host.root(async (root) => {
			const control = await root.get(AutomationStore, {});
			try {
				await control.switchOn({ automation: thing as never, on: true, off: "" }, root);
			} finally {
				(control as { release?: () => void }).release?.();
			}
		}, context);
		await t.host.root(async (root) => {
			const control = await root.get(AutomationStore, {});
			try {
				const made = await control.claimDue({ now: at as never, limit: 20 }, root);
				assert.equal(
					made.some((run) => run.automation === (thing as never)),
					true,
				);
				const pending = await control.pending({ limit: 50 }, root);
				assert.equal(
					pending.some((message) => message.automation === (thing as never)),
					true,
				);
			} finally {
				(control as { release?: () => void }).release?.();
			}
		}, context);
	});
});
