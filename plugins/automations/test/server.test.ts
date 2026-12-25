import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { person, type TestServer, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { AutomationKind, type Settings } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

function settings(overrides: Partial<Settings> = {}): Settings {
	return {
		description: "Daily check",
		trigger: {
			kind: "schedule",
			rule: { kind: "fixed", time: "09:00", days: [], timeZone: "UTC" },
		},
		prompt: "Check the deploy",
		target: {
			mode: "new_session",
			session: "" as never,
			model: null,
			tools: "standard",
			guardrail: "ask",
			title: "",
			delivery: "followUp",
		},
		limits: { catchUpHours: 6, perHour: 12 },
		...overrides,
	} as Settings;
}

let t: TestServer;
before(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
});
after(async () => {
	await t?.close(context);
});

describe("automations on a Pi", () => {
	it("creates paused, switches on with a next time, previews and runs now", async () => {
		const store = await thingsStore(t.host, context);
		const ann = await person(t, { name: "Ann", in: [store.pi], role: "editor" }, context);
		const client = await t.client(ann, context);
		const thing = await store.make(
			{
				kind: AutomationKind.name,
				name: "Daily check",
				workspace: store.pi,
				input: { settings: settings() },
				by: { kind: "system", as: "owner" },
			},
			context,
		);
		const ref = await client.get(AutomationKind.contract, { workspace: store.pi, thing }, context);
		assert.equal(ref.enabled!.value, false);
		assert.equal(ref.settings!.value.prompt, "Check the deploy");
		await ref.change!({ prompt: "Check the deploy and report" }, context);
		await until(ref.settings!, (value) => value.prompt === "Check the deploy and report", context);
		await ref.switchOn!({ on: true }, context);
		await until(ref.enabled!, (value) => value, context);
		await until(ref.status!, (value) => value.nextAt > 0, context);
		const preview = await ref.preview!({}, context);
		assert.match(preview.prompt, /Check the deploy and report/);
		assert.match(preview.prompt, /SCHEDULED RUN/);
		assert.equal(preview.problem, "");
		const run = await ref.runNow!({}, context);
		assert.equal(run.status, "pending");
		assert.equal(run.source, "manual");
		const { runs } = await ref.log!({ limit: 10 }, context);
		assert.equal(
			runs.some((each) => each.run === run.run),
			true,
		);
	});

	it("lets a viewer read but not change or run", async () => {
		const store = await thingsStore(t.host, context);
		const ann = await person(t, { name: "Ann2", in: [store.pi], role: "editor" }, context);
		const bob = await person(t, { name: "Bob2", in: [store.pi], role: "viewer" }, context);
		const thing = await store.make(
			{
				kind: AutomationKind.name,
				name: "Daily check",
				workspace: store.pi,
				input: { settings: settings() },
				by: { kind: "person", person: ann.person },
			},
			context,
		);
		const bobClient = await t.client(bob, context);
		const ref = await bobClient.get(AutomationKind.contract, { workspace: store.pi, thing }, context);
		assert.equal(ref.settings!.value.prompt, "Check the deploy");
		assert.equal(ref.change, undefined);
		assert.equal(ref.switchOn, undefined);
		assert.equal(ref.runNow, undefined);
	});

	it("makes a webhook secret once and stores only its hint", async () => {
		const store = await thingsStore(t.host, context);
		const ann = await person(t, { name: "Ann3", in: [store.pi], role: "editor" }, context);
		const client = await t.client(ann, context);
		const thing = await store.make(
			{
				kind: AutomationKind.name,
				name: "Hook",
				workspace: store.pi,
				input: { settings: settings({ trigger: { kind: "webhook", auth: "token", filters: [] } }) },
				by: { kind: "person", person: ann.person },
			},
			context,
		);
		const ref = await client.get(AutomationKind.contract, { workspace: store.pi, thing }, context);
		let made: { secret: string } | undefined;
		for (let attempt = 0; made === undefined; attempt += 1) {
			try {
				made = await ref.newSecret!({}, context);
			} catch (error) {
				if (attempt >= 5 || (error as { code?: string }).code !== "pi.secrets.vault-failed") throw error;
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
		}
		const { secret } = made;
		assert.ok(secret.length >= 16);
		await until(ref.status!, (value) => value.secretHint === secret.slice(0, 4), context);
		assert.equal(ref.status!.value.secretHint.includes(secret), false);
		assert.match(ref.status!.value.hookPath, /\/hook\//);
	});

	it("rejects an invalid schedule before it is made", async () => {
		const store = await thingsStore(t.host, context);
		const ann = await person(t, { name: "Ann4", in: [store.pi], role: "editor" }, context);
		await assert.rejects(
			store.make(
				{
					kind: AutomationKind.name,
					name: "Bad",
					workspace: store.pi,
					input: {
						settings: settings({
							trigger: { kind: "schedule", rule: { kind: "cron", expression: "* * * *", timeZone: "UTC" } },
						}),
					},
					by: { kind: "person", person: ann.person },
				},
				context,
			),
			/cron needs five fields/,
		);
	});
});
