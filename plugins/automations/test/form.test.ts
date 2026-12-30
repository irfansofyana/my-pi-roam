// What the automation form works out: which edits remain, what is wrong before the server is asked, and date-times.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_TARGET, FIRST_LIMITS, type ScheduleRule, type Settings } from "../contract.ts";
import { editsOf, editsOnto, isoOf, localInput, problemOf } from "../form.ts";

const NOW = Date.parse("2026-03-02T10:00:00Z");

const settings = (overrides: Partial<Settings> = {}): Settings => ({
	description: "",
	trigger: { kind: "schedule", rule: { kind: "fixed", time: "09:00", days: [1], timeZone: "Asia/Jakarta" } },
	prompt: "Check the deploy",
	target: DEFAULT_TARGET,
	limits: FIRST_LIMITS,
	...overrides,
});

const ruled = (rule: ScheduleRule) => problemOf(settings({ trigger: { kind: "schedule", rule } }), NOW);

describe("the edits of a form", () => {
	it("are only the parts that differ, and none once typed back", () => {
		const saved = settings();
		assert.equal(editsOf(saved, settings()), null);
		assert.deepEqual(editsOf(saved, settings({ prompt: "Other" })), { prompt: "Other" });
		const webhook = settings({ trigger: { kind: "webhook", auth: "token", filters: [] } });
		const cleared = { ...webhook, trigger: { ...webhook.trigger, dedupeKey: undefined } } as Settings;
		assert.equal(editsOf(webhook, cleared), null, "a key left out and an undefined one are the same");
	});

	it("go on top of what someone else saved meanwhile, field by field", () => {
		const target = (own: Partial<Settings["target"]>) => settings({ target: { ...DEFAULT_TARGET, ...own } });
		const mine = { from: settings(), to: target({ tools: "read" }) };
		assert.deepEqual(editsOnto(target({ title: "Theirs" }), mine), target({ title: "Theirs", tools: "read" }));
		assert.equal(editsOnto(target({ tools: "standard", title: "Theirs" }), mine).target.tools, "read");
		assert.equal(editsOf(mine.to, editsOnto(mine.to, mine)), null, "nothing is left once they are saved");

		const timed = (time: string, days: number[]) =>
			settings({ trigger: { kind: "schedule", rule: { kind: "fixed", time, days, timeZone: "Asia/Jakarta" } } });
		const later = { from: timed("09:00", [1]), to: timed("10:30", [1]) };
		assert.deepEqual(editsOnto(timed("09:00", [1, 2]), later), timed("10:30", [1, 2]));
	});

	it("never mix two models, or two kinds of trigger", () => {
		const model = (provider: string, id: string) =>
			settings({ target: { ...DEFAULT_TARGET, model: { provider, model: id } as never } });
		const picked = { from: model("a", "one"), to: model("a", "two") };
		assert.deepEqual(editsOnto(model("b", "one"), picked), model("a", "two"));

		const hourly = settings({ trigger: { kind: "schedule", rule: { kind: "interval", minutes: 60 } } });
		const webhook = settings({ trigger: { kind: "webhook", auth: "token", filters: [] } });
		assert.deepEqual(editsOnto(hourly, { from: settings(), to: webhook }), webhook);
		assert.deepEqual(editsOnto(webhook, { from: settings(), to: hourly }), hourly);
	});
});

describe("what is wrong with a form", () => {
	it("names the field and what to do", () => {
		assert.equal(problemOf(settings(), NOW), undefined);
		assert.deepEqual(problemOf(settings({ prompt: " " }), NOW), { field: "prompt", say: "noPrompt" });
		const existing = settings({ target: { ...DEFAULT_TARGET, mode: "existing_session" } });
		assert.deepEqual(problemOf(existing, NOW), { field: "session", say: "noTargetSession" });
	});

	it("checks each kind of schedule", () => {
		const timeZone = "Asia/Jakarta";
		assert.equal(ruled({ kind: "fixed", time: "", days: [], timeZone })?.say, "badTime");
		assert.equal(ruled({ kind: "fixed", time: "09:00", days: [], timeZone: "Jakarta" })?.say, "badZone");
		assert.equal(ruled({ kind: "interval", minutes: Number.NaN })?.say, "badNumber");
		assert.equal(ruled({ kind: "interval", minutes: 4 })?.say, "badNumber");
		assert.equal(ruled({ kind: "once", at: "" })?.say, "badOnce");
		assert.equal(ruled({ kind: "once", at: "2026-03-02T09:59:00Z" })?.say, "badOnce");
		assert.equal(ruled({ kind: "once", at: "2026-03-02T10:01:00Z" }), undefined);
		assert.equal(ruled({ kind: "cron", expression: "0 9 *", timeZone })?.say, "badCron");
	});

	it("checks only the limit the trigger uses", () => {
		const limits = { catchUpHours: Number.NaN, perHour: 12 };
		assert.equal(problemOf(settings({ limits }), NOW)?.field, "catch-up");
		const trigger = { kind: "webhook", auth: "token", filters: [] } as const;
		assert.equal(problemOf(settings({ limits, trigger: { ...trigger, filters: [] } }), NOW), undefined);
		const filters = [{ path: "", equals: "" }];
		assert.equal(problemOf(settings({ trigger: { ...trigger, filters } }), NOW)?.say, "badFilter");
	});
});

describe("a date-time field", () => {
	it("reads back the minute it wrote, and nothing while empty", () => {
		assert.equal(localInput(isoOf("2026-03-02T09:30")), "2026-03-02T09:30");
		assert.equal(isoOf(""), "");
		assert.equal(localInput(""), "");
	});
});
