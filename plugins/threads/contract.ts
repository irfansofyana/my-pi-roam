// What the threads plugin stores and lists: four private marks a person files a session with, and the Selections the
// sidebar reads. A server condition can't read the clock nor the person's open requests, so each Selection is one
// slice and the page pools them and decides each session's group (`grouping.ts`).

import { allOf, attention, bool, type EpochMs, int, marked, oneOf, unread } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { threadsPlugin } from "./plugin.ts";

/**
 * How the person filed a session: not at all, snoozed, settled, or returned (woken or taken out of Settled, so it
 * stands in the Inbox at the time it came back rather than at its last message).
 */
export const Filed = threadsPlugin.mark("filed", oneOf("", "snoozed", "settled", "returned"), "");

/** When it was filed so; a settled session with a newer message is back in play. */
export const FiledAt = threadsPlugin.mark("filed-at", int({ min: 0 }), 0 as EpochMs);

/** When a snoozed session wakes; 0: not snoozed. */
export const SnoozedUntil = threadsPlugin.mark("snoozed-until", int({ min: 0 }), 0 as EpochMs);

/** Whether the session had already failed when it was snoozed: that failure alone doesn't wake it. */
export const FailedBefore = threadsPlugin.mark("failed-before", bool(), false);

/**
 * The coding app's own pin mark, by name: its declaration is the coding plugin's, so this names it rather than
 * importing it.
 */
export const PinMark = { name: "pi.coding.pinned" } as const;

const SESSIONS = { kinds: [SessionWorkspace], depth: "below" } as const;
const NEWEST = [{ by: "touchedAt", dir: "desc" }] as const;

/** Never filed, not pinned, not at work: most of the Inbox. */
export const UnfiledSessions = threadsPlugin.selection("unfiled", {
	...SESSIONS,
	where: allOf(marked(Filed, ""), marked(PinMark, false), attention("none", "failed", "needs-you")),
	sort: [...NEWEST],
});

/** Woken or unsettled, the latest return first. */
export const ReturnedSessions = threadsPlugin.selection("returned", {
	...SESSIONS,
	where: marked(Filed, "returned"),
	sort: [{ by: "mark", mark: FiledAt.name, dir: "desc" }],
});

/** Settled, then spoken in again: back in play, so the Inbox shows it. */
export const RevivedSessions = threadsPlugin.selection("revived", {
	...SESSIONS,
	where: allOf(marked(Filed, "settled"), unread(FiledAt, "touchedAt")),
	sort: [...NEWEST],
});

export const PinnedSessions = threadsPlugin.selection("pinned", {
	...SESSIONS,
	where: marked(PinMark, true),
	sort: [...NEWEST],
});

export const WorkingSessions = threadsPlugin.selection("working", {
	...SESSIONS,
	where: attention("working"),
	sort: [...NEWEST],
});

/** Snoozed, the next to wake first. */
export const SnoozedSessions = threadsPlugin.selection("snoozed", {
	...SESSIONS,
	where: marked(Filed, "snoozed"),
	sort: [{ by: "mark", mark: SnoozedUntil.name, dir: "asc" }],
});

/** Settled, the latest first. */
export const SettledSessions = threadsPlugin.selection("settled", {
	...SESSIONS,
	where: marked(Filed, "settled"),
	sort: [{ by: "mark", mark: FiledAt.name, dir: "desc" }],
});

/** Every session, the last made first: whose project New starts in (`rail.tsx`). */
export const MadeSessions = threadsPlugin.selection("made", {
	...SESSIONS,
	sort: [{ by: "madeAt", dir: "desc" }],
});

/** Every mark the threads plugin declares. */
export const MARKS = [Filed, FiledAt, SnoozedUntil, FailedBefore] as const;

/** Every Selection the threads plugin registers. */
export const SELECTIONS = [
	UnfiledSessions,
	ReturnedSessions,
	RevivedSessions,
	PinnedSessions,
	WorkingSessions,
	SnoozedSessions,
	SettledSessions,
	MadeSessions,
] as const;
