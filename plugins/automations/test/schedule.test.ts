import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ScheduleRule } from "../contract.ts";
import { localParts, nextAfter, nextTimes, parseCron, ScheduleError, validateRule, zonedToUtc } from "../schedule.ts";

describe("schedule parsing and next times", () => {
	it("parses cron presets and fields", () => {
		const spec = parseCron("*/15 9-17 * * MON-FRI");
		assert.deepEqual([...spec.minute], [0, 15, 30, 45]);
		assert.deepEqual([...spec.hour], [9, 10, 11, 12, 13, 14, 15, 16, 17]);
		assert.deepEqual([...spec.dow].sort(), [1, 2, 3, 4, 5]);
		assert.deepEqual([...parseCron("@daily").hour], [0]);
		assert.throws(() => parseCron("* * *"), ScheduleError);
		assert.throws(() => parseCron("60 * * * *"), ScheduleError);
	});

	it("computes once, interval and fixed times in an IANA zone", () => {
		const at = "2026-12-24T09:00:00.000Z";
		const once: ScheduleRule = { kind: "once", at };
		assert.equal(nextAfter(once, Date.parse("2026-12-23T00:00:00Z")), Date.parse(at));
		assert.equal(nextAfter(once, Date.parse(at)), null);
		const interval: ScheduleRule = { kind: "interval", minutes: 15 };
		assert.equal(nextAfter(interval, 1_000), 1_000 + 15 * 60_000);
		const fixed: ScheduleRule = {
			kind: "fixed",
			time: "09:00",
			days: [],
			timeZone: "Asia/Jakarta",
		};
		const next = nextAfter(fixed, Date.parse("2026-12-20T00:00:00Z"));
		assert.equal(next, Date.parse("2026-12-20T02:00:00Z"));
		const weekly: ScheduleRule = {
			kind: "fixed",
			time: "09:00",
			days: [1, 3],
			timeZone: "UTC",
		};
		// 2026-12-20 is a Sunday; next Monday 09:00 UTC is the 21st.
		assert.equal(nextAfter(weekly, Date.parse("2026-12-20T12:00:00Z")), Date.parse("2026-12-21T09:00:00Z"));
	});

	it("handles DST gap and repeated wall time", () => {
		const gap = zonedToUtc(2026, 3, 8, 2, 30, "America/New_York");
		assert.deepEqual(localParts(gap, "America/New_York"), {
			year: 2026,
			month: 3,
			day: 8,
			hour: 3,
			minute: 0,
		});
		const repeated = zonedToUtc(2026, 11, 1, 1, 30, "America/New_York");
		assert.equal(repeated, Date.parse("2026-11-01T05:30:00Z"));
	});

	it("lists next times and validates rules", () => {
		const rule: ScheduleRule = { kind: "fixed", time: "09:00", days: [1, 2, 3, 4, 5], timeZone: "UTC" };
		const times = nextTimes(rule, Date.parse("2026-12-20T10:00:00Z"), 3, "UTC");
		assert.equal(times.length, 3);
		assert.equal(new Date(times[0]!).toISOString(), "2026-12-21T09:00:00.000Z");
		assert.equal(new Date(times[1]!).toISOString(), "2026-12-22T09:00:00.000Z");
		assert.throws(() => validateRule({ kind: "cron", expression: "bad", timeZone: "UTC" }), ScheduleError);
		assert.throws(
			() => validateRule({ kind: "fixed", time: "09:00", days: [], timeZone: "Not/AZone" }),
			ScheduleError,
		);
	});
});
