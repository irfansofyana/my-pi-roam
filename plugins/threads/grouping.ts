// Which sidebar group a session is in, decided on the page over its row's facts, the person's marks, the clock and
// the person's open requests. Pure data and functions, so the rules are one test (`test/grouping.test.ts`).

import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { FailedBefore, Filed, FiledAt, PinMark, SnoozedUntil } from "./contract.ts";

/** The sidebar's groups, in the order the rail shows them (what needs the person first). */
export type Group = "needs" | "pinned" | "working" | "open" | "snoozed" | "settled";

/** What a session's group is read from: a Selection row and a present rail row both give these. */
export type SessionFacts = Pick<SelectionRow, "marks" | "attention" | "touchedAt">;

/** The sessions waiting on the person, each with its newest open request's time. */
export type Waiting = ReadonlyMap<WorkspaceId, number>;

/** How the person filed a session. A row holds only stored marks: a missing one is at its fallback. */
export type Filing = {
	readonly filed: string;
	readonly at: number;
	readonly until: number;
	readonly failedBefore: boolean;
	readonly pinned: boolean;
};

/** What the person's marks on a session say about how it is filed. */
export function filingOf(marks: Readonly<Record<string, string | number | boolean>>): Filing {
	const number = (name: string): number => {
		const value = marks[name];
		return typeof value === "number" ? value : 0;
	};
	const filed = marks[Filed.name];
	return {
		filed: typeof filed === "string" ? filed : "",
		at: number(FiledAt.name),
		until: number(SnoozedUntil.name),
		failedBefore: marks[FailedBefore.name] === true,
		pinned: marks[PinMark.name] === true,
	};
}

/**
 * Whether a snoozed session needs the person before its time: it asked something, or failed, since it was snoozed.
 * An answer alone never wakes it, and what was already open then was put off with it.
 */
function raisedHand(facts: SessionFacts, requestAt: number | undefined): boolean {
	const { at, failedBefore } = filingOf(facts.marks);
	if (requestAt !== undefined && requestAt > at) return true;
	return facts.attention === "failed" && (!failedBefore || facts.touchedAt > at);
}

/** What a session in play is at that is worth a look: it waits on the person, it failed, or it is at work. */
export type Activity = "needs-you" | "failed" | "working";

function activityOf(facts: SessionFacts, requestAt: number | undefined): Activity | undefined {
	// An agent parked on a question still says it is working.
	if (requestAt !== undefined) return "needs-you";
	return facts.attention === "none" ? undefined : facts.attention;
}

/** How many of `rows` are at each activity; one snoozed or settled is out of sight, so it counts for none. */
export function activityCounts(
	rows: Iterable<SessionFacts & { readonly row: WorkspaceId }>,
	waiting: Waiting,
	now: number,
): Readonly<Record<Activity, number>> {
	const counts: Record<Activity, number> = { "needs-you": 0, failed: 0, working: 0 };
	for (const row of rows) {
		const requestAt = waiting.get(row.row);
		const group = groupOf(row, requestAt, now);
		const activity = activityOf(row, requestAt);
		if (activity !== undefined && group !== "snoozed" && group !== "settled") counts[activity]++;
	}
	return counts;
}

/** Which group `facts` belongs to at `now`, with `requestAt` its newest open request's time (if any). */
export function groupOf(facts: SessionFacts, requestAt: number | undefined, now: number): Group {
	const { filed, at, until, pinned } = filingOf(facts.marks);
	if (filed === "snoozed" && until > now && !raisedHand(facts, requestAt)) return "snoozed";
	const settled = filed === "settled" && (at === 0 || facts.touchedAt <= at);
	if (settled && requestAt === undefined) return "settled";
	if (pinned) return "pinned";
	const activity = activityOf(facts, requestAt);
	if (activity === undefined) return "open";
	return activity === "working" ? "working" : "needs";
}

/**
 * When a snoozed session came back, for one whose snooze is over but still stored; `undefined`: nothing to store.
 * `until` 0 is a snooze another page is still writing.
 */
export function returnedAt(facts: SessionFacts, requestAt: number | undefined, now: number): number | undefined {
	const { filed, until } = filingOf(facts.marks);
	if (filed !== "snoozed" || until === 0 || groupOf(facts, requestAt, now) === "snoozed") return undefined;
	return Math.min(now, until);
}

/** When the next snooze of `rows` ends after `now`. */
export function nextWake(rows: readonly SessionFacts[], now: number): number | undefined {
	const times = rows.map((row) => filingOf(row.marks).until).filter((until) => until > now);
	return times.length === 0 ? undefined : Math.min(...times);
}

/** A returned or just woken session stands where it came back; any other at its newest message. */
function openTime(facts: SessionFacts, now: number): number {
	const { filed, at, until } = filingOf(facts.marks);
	if (filed === "returned") return Math.max(at, facts.touchedAt);
	return filed === "snoozed" ? Math.max(Math.min(until, now), facts.touchedAt) : facts.touchedAt;
}

/** `rows` (a session may be in several lists) by group, each in its group's order. */
export function grouped<R extends SessionFacts & { readonly row: WorkspaceId }>(
	rows: Iterable<R>,
	waiting: Waiting,
	now: number,
): Readonly<Record<Group, readonly R[]>> {
	const groups: Record<Group, R[]> = { needs: [], pinned: [], working: [], open: [], snoozed: [], settled: [] };
	const seen = new Set<WorkspaceId>();
	for (const row of rows) {
		if (seen.has(row.row)) continue;
		seen.add(row.row);
		groups[groupOf(row, waiting.get(row.row), now)].push(row);
	}
	const newest =
		<T>(time: (row: T) => number) =>
		(a: T, b: T) =>
			time(b) - time(a);
	groups.pinned.sort(newest((row) => row.touchedAt));
	groups.working.sort(newest((row) => row.touchedAt));
	groups.needs.sort(newest((row) => openTime(row, now)));
	groups.open.sort(newest((row) => openTime(row, now)));
	groups.snoozed.sort((a, b) => filingOf(a.marks).until - filingOf(b.marks).until);
	groups.settled.sort(newest((row) => filingOf(row.marks).at));
	return groups;
}
