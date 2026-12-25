// Filing a session: its marks, written one after another (`MyMarks` sets one a call). `Filed` goes first, so a write
// that stops halfway leaves the session in a list that shows it (`groupOf` reads a snooze with no time yet as not
// snoozed).

import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { FailedBefore, Filed, FiledAt, PinMark, SnoozedUntil } from "./contract.ts";
import type { SessionFacts } from "./grouping.ts";

/** The one call of `MyMarks` used here: set one mark on a session. */
export type SetMark = (
	args: {
		readonly workspace: WorkspaceId;
		readonly row: WorkspaceId;
		readonly mark: string;
		readonly value: boolean | number | string;
	},
	ctx: Context,
) => Promise<unknown>;

type Change = readonly [{ readonly name: string }, boolean | number | string];

async function write(set: SetMark, session: WorkspaceId, changes: readonly Change[], ctx: Context): Promise<void> {
	for (const [mark, value] of changes) await set({ workspace: session, row: session, mark: mark.name, value }, ctx);
}

/** Puts the session away until `until`; a failure it already has doesn't wake it again. */
export function snooze(
	set: SetMark,
	session: WorkspaceId,
	failed: boolean,
	until: number,
	ctx: Context,
): Promise<void> {
	return write(
		set,
		session,
		[
			[FailedBefore, failed],
			[Filed, "snoozed"],
			[FiledAt, Date.now()],
			[SnoozedUntil, until],
		],
		ctx,
	);
}

/** Settles it: ends its snooze and its pin, as a done thread should. */
export function settle(set: SetMark, session: WorkspaceId, facts: SessionFacts, ctx: Context): Promise<void> {
	return write(
		set,
		session,
		[
			[Filed, "settled"],
			// Never before its newest message, whose time is another machine's clock.
			[FiledAt, Math.max(Date.now(), facts.touchedAt)],
			[SnoozedUntil, 0],
			[PinMark, false],
		],
		ctx,
	);
}

/** Back to the Inbox, standing at `at` (the time it returned). */
export function giveBack(set: SetMark, session: WorkspaceId, at: number, ctx: Context): Promise<void> {
	return write(
		set,
		session,
		[
			[Filed, "returned"],
			[FiledAt, at],
			[SnoozedUntil, 0],
		],
		ctx,
	);
}
