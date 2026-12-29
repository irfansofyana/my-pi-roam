// The Threads grouping rules and the snooze presets, pure: which group a session is in, when a snooze is over, and
// the absolute time each preset lands on.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { FailedBefore, Filed, FiledAt, PinMark, SnoozedUntil } from "../contract.ts";
import { activityCounts, filingOf, grouped, groupOf, nextWake, returnedAt, type SessionFacts } from "../grouping.ts";
import {
	fieldTime,
	fieldValue,
	INDEFINITE,
	inDays,
	inHours,
	nextMondayAtNine,
	quickChoices,
	tomorrowAtNine,
	wakeLabel,
} from "../presets.ts";

const HOUR = 3_600_000;
const at = (ms: number): EpochMs => ms as EpochMs;
const NOW = at(1_800_000_000_000);

/** Facts of a session with the marks given (names are the contract's). */
function facts(
	marks: Readonly<Record<string, string | number | boolean>> = {},
	over: Partial<SessionFacts> = {},
): SessionFacts {
	return { marks, attention: "none", touchedAt: at(NOW - HOUR), ...over };
}

const snoozed = (
	until: number,
	over: Partial<SessionFacts> = {},
	extra: Readonly<Record<string, string | number | boolean>> = {},
): SessionFacts =>
	facts({ [Filed.name]: "snoozed", [FiledAt.name]: NOW - 30 * 60_000, [SnoozedUntil.name]: until, ...extra }, over);

describe("groupOf", () => {
	it("files an idle unfiled session as open", () => {
		assert.equal(groupOf(facts(), undefined, NOW), "open");
	});

	it("puts a working session in Working unless it waits on a request", () => {
		const working = facts({}, { attention: "working" });
		assert.equal(groupOf(working, undefined, NOW), "working");
		assert.equal(groupOf(working, NOW - 1_000, NOW), "needs");
	});

	it("puts a failed session, or one that asks, in Needs you", () => {
		assert.equal(groupOf(facts({}, { attention: "failed" }), undefined, NOW), "needs");
		assert.equal(groupOf(facts({}, { attention: "needs-you" }), undefined, NOW), "needs");
	});

	it("shows a pinned session in Pinned unless it is snoozed or settled", () => {
		const pinned = facts({ [PinMark.name]: true });
		assert.equal(groupOf(pinned, undefined, NOW), "pinned");
		assert.equal(groupOf(snoozed(NOW + HOUR, {}, { [PinMark.name]: true }), undefined, NOW), "snoozed");
	});

	it("keeps a snoozed session out of sight until its time, unless it fails or asks since", () => {
		assert.equal(groupOf(snoozed(NOW + HOUR), undefined, NOW), "snoozed");
		assert.equal(groupOf(snoozed(NOW - 1), undefined, NOW), "open");
		// A request raised after the snooze wakes it; one already open then was put off with it.
		assert.equal(groupOf(snoozed(NOW + HOUR), NOW - 1_000, NOW), "needs");
		assert.equal(groupOf(snoozed(NOW + HOUR), NOW - HOUR, NOW), "snoozed");
		// A failure after the snooze wakes it; a failure already there when snoozed doesn't.
		assert.equal(groupOf(snoozed(NOW + HOUR, { attention: "failed" }), undefined, NOW), "needs");
		assert.equal(
			groupOf(snoozed(NOW + HOUR, { attention: "failed" }, { [FailedBefore.name]: true }), undefined, NOW),
			"snoozed",
		);
	});

	it("settles a session until it gets a newer message or waits on a request", () => {
		const settled = facts({ [Filed.name]: "settled", [FiledAt.name]: NOW - 1_000 });
		assert.equal(groupOf(settled, undefined, NOW), "settled");
		assert.equal(groupOf(settled, NOW - 500, NOW), "needs");
		assert.equal(
			groupOf(
				facts({ [Filed.name]: "settled", [FiledAt.name]: NOW - HOUR }, { touchedAt: at(NOW - 1) }),
				undefined,
				NOW,
			),
			"open",
		);
	});

	it("reads a returned session as an unfiled one, standing where it returned", () => {
		const back = facts({ [Filed.name]: "returned", [FiledAt.name]: NOW - 10_000 });
		assert.equal(groupOf(back, undefined, NOW), "open");
	});
});

describe("returnedAt", () => {
	it("answers when an ended snooze should store its return, once", () => {
		const ended = snoozed(NOW - 5_000);
		assert.equal(returnedAt(ended, undefined, NOW), NOW - 5_000);
		// Still snoozed, not snoozed at all, or a snooze still being written (`until` 0): nothing to store.
		assert.equal(returnedAt(snoozed(NOW + HOUR), undefined, NOW), undefined);
		assert.equal(returnedAt(facts(), undefined, NOW), undefined);
		assert.equal(returnedAt(snoozed(0), undefined, NOW), undefined);
	});
});

describe("grouped", () => {
	it("pools the slices, dedupes a session and sorts each group", () => {
		const row = (row: number, over: Partial<SessionFacts>) => ({ row: row as never, ...facts({}, over) });
		const rows = [
			row(1, { touchedAt: at(NOW - 3) }),
			row(2, { touchedAt: at(NOW - 1) }),
			row(1, { touchedAt: at(NOW - 3) }),
			row(3, { attention: "working", touchedAt: at(NOW - 2) }),
		];
		const g = grouped(rows, new Map([[3 as never, NOW - 1]]), NOW);
		// Session 3 waits on a request, so it needs the person rather than being in Working.
		assert.deepEqual(
			g.needs.map((r) => r.row),
			[3],
		);
		assert.deepEqual(
			g.open.map((r) => r.row),
			[2, 1],
		);
		assert.equal(g.working.length, 0);
	});
});

describe("activityCounts", () => {
	it("counts what needs the person, failed and works, but nothing snoozed or settled", () => {
		const settled = { [Filed.name]: "settled", [FiledAt.name]: NOW };
		const rows = [
			facts({}, { attention: "working" }),
			facts({}, { attention: "working" }),
			facts({ [PinMark.name]: true }, { attention: "failed" }),
			facts(settled, { attention: "failed" }),
			snoozed(NOW + HOUR, { attention: "failed" }, { [FailedBefore.name]: true }),
			facts(),
		].map((each, i) => ({ ...each, row: i as never }));
		assert.deepEqual(activityCounts(rows, new Map([[0 as never, NOW]]), NOW), {
			"needs-you": 1,
			failed: 1,
			working: 1,
		});
	});
});

describe("nextWake", () => {
	it("is the soonest snooze still ahead", () => {
		assert.equal(nextWake([snoozed(NOW + 2 * HOUR), snoozed(NOW + HOUR), snoozed(NOW - 1)], NOW), NOW + HOUR);
		assert.equal(nextWake([facts()], NOW), undefined);
	});
});

describe("filingOf", () => {
	it("reads the fallbacks of missing marks", () => {
		assert.deepEqual(filingOf({}), { filed: "", at: 0, until: 0, failedBefore: false, pinned: false });
	});
});

describe("snooze choices", () => {
	it("offers half an hour, an hour, tomorrow, next Monday and indefinitely", () => {
		const monday = new Date(2026, 0, 5, 10, 30).getTime();
		const choices = quickChoices(monday);
		assert.deepEqual(
			choices.map((choice) => choice.id),
			["halfHour", "hour", "tomorrow", "nextMonday", "indefinite"],
		);
		assert.equal(choices[0]?.until, monday + 30 * 60_000);
		assert.equal(choices[1]?.until, monday + HOUR);
		assert.equal(choices[2]?.until, new Date(2026, 0, 6, 9, 0).getTime());
		assert.equal(choices[3]?.until, new Date(2026, 0, 12, 9, 0).getTime());
		assert.equal(choices[4]?.until, INDEFINITE);
	});

	it("drops a quick choice whose time an earlier one already gives", () => {
		// On a Sunday, tomorrow at 9:00 IS next Monday at 9:00: "next Monday" is left out.
		const sunday = new Date(2026, 0, 4, 10, 30).getTime();
		const choices = quickChoices(sunday);
		assert.equal(
			choices.some((choice) => choice.id === "nextMonday"),
			false,
		);
		assert.equal(choices.find((choice) => choice.id === "tomorrow")?.until, new Date(2026, 0, 5, 9, 0).getTime());
	});

	it("lands at 9:00 tomorrow and on the next Monday at 9:00, local time", () => {
		// Monday 5 January 2026, 10:30 local time.
		const monday = new Date(2026, 0, 5, 10, 30).getTime();
		assert.equal(tomorrowAtNine(monday), new Date(2026, 0, 6, 9, 0).getTime());
		assert.equal(nextMondayAtNine(monday), new Date(2026, 0, 12, 9, 0).getTime());
		// Wednesday 7 January 2026, 10:30 local time: the coming Monday is the 12th.
		const wednesday = new Date(2026, 0, 7, 10, 30).getTime();
		assert.equal(nextMondayAtNine(wednesday), new Date(2026, 0, 12, 9, 0).getTime());
		// Monday at 08:00: "next Monday" is still a week away.
		const earlyMonday = new Date(2026, 0, 5, 8, 0).getTime();
		assert.equal(nextMondayAtNine(earlyMonday), new Date(2026, 0, 12, 9, 0).getTime());
	});

	it("counts spans from the moment pressed", () => {
		const before = Date.now();
		const hours = inHours(3);
		const after = Date.now();
		assert.ok(hours >= before + 3 * HOUR && hours <= after + 3 * HOUR);
		const days = inDays(2);
		const expected = new Date();
		expected.setDate(expected.getDate() + 2);
		assert.ok(Math.abs(days - expected.getTime()) < 1_000);
	});

	it("round-trips a datetime-local field value in local time", () => {
		const atTime = new Date(2026, 4, 9, 14, 5).getTime();
		assert.equal(fieldValue(atTime), "2026-05-09T14:05");
		assert.equal(fieldTime("2026-05-09T14:05"), atTime);
		assert.equal(fieldTime(""), undefined);
	});

	it("labels a wake by time today, by day later, and nothing indefinitely", () => {
		const now = new Date(2026, 0, 5, 10, 0).getTime();
		assert.match(wakeLabel(new Date(2026, 0, 5, 21, 30).getTime(), now, "en-US") ?? "", /9:30/);
		assert.match(wakeLabel(new Date(2026, 0, 6, 9, 0).getTime(), now, "en-US") ?? "", /9:00/);
		assert.equal(wakeLabel(INDEFINITE, now), undefined);
	});
});
