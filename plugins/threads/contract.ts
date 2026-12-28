// What the threads plugin stores and lists: four private marks a person files a session with, and the Selections the
// sidebar reads. A server condition can't read the clock nor the person's open requests, so each Selection is one
// slice and the page pools them and decides each session's group (`grouping.ts`).

import {
	allOf,
	arr,
	attention,
	bool,
	EpochMs,
	int,
	listOf,
	marked,
	method,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	str,
	unread,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { threadsPlugin } from "./plugin.ts";

/**
 * How the person filed a session: not at all, snoozed, settled, or returned (woken or taken out of Settled, so it
 * stands in Open at the time it came back rather than at its last message).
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

/** Never filed, not pinned, not at work: most of Open, and of Needs you. */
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

/** Settled, then spoken in again: back in play, so Open shows it. */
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

/** At work, failed or waiting on an answer: what Needs you and Working show, and what a folded project counts. */
export const ActiveSessions = threadsPlugin.selection("active", {
	...SESSIONS,
	where: attention("working", "failed", "needs-you"),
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

/** How GitHub has a pull request: open, a draft, merged, or closed. */
export const PULL_STATES = ["open", "draft", "merged", "closed"] as const;

/** A pull request's state (one of `PULL_STATES`). */
export const PullState = oneOf(...PULL_STATES);

/** A pull request's state (see `PullState`). */
export type PullState = Static<typeof PullState>;

/** A pull request of a session's, as GitHub last said it; `syncedAt` 0 and no title: not asked yet. */
export const Pull = obj({
	url: str({ min: 1, max: 300 }),
	repo: str(),
	number: int({ min: 1 }),
	title: str(),
	state: PullState,
	syncedAt: EpochMs,
});

/** A pull request of a session's (see `Pull`). */
export type Pull = Static<typeof Pull>;

/**
 * A session's pull requests, for whoever is present in it: its worker finds them in what its agents ran and its
 * people linked, the page showing them asks the server to read those due again with `gh` on the machine the session
 * worked on.
 */
export const SessionPulls = threadsPlugin.remote("pulls", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { pulls: listOf(Pull) },
	methods: {
		/** The session's agents, on `machine`, worked on `urls`; `changed`: what is stored may be out of date. */
		found: method(obj({ urls: arr(str({ max: 300 }), { max: 50 }), machine: MachineId, changed: bool() })),
		/** Reads the pull requests that are due (`dueAt`) from GitHub again. */
		refresh: method(obj({})),
	},
});

/** Every Selection the threads plugin registers. */
export const SELECTIONS = [
	UnfiledSessions,
	ReturnedSessions,
	RevivedSessions,
	PinnedSessions,
	ActiveSessions,
	SnoozedSessions,
	SettledSessions,
	MadeSessions,
] as const;
