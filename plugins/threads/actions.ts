// What the threads plugin adds to a session's row menu: Snooze (the sheet asks for the time), Wake from Snoozed,
// Settle and Back to Inbox.

import type { Context } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { CalendarMonthIcon, InboxIcon, TaskAltIcon } from "@earendil-works/pi-roam/v1/web";
import type { RailAction, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { askAfterMenu } from "./asking.ts";
import { giveBack, settle } from "./filing.ts";
import { filingOf, type Group, groupOf, type SessionFacts } from "./grouping.ts";
import { heldMarks } from "./marks-held.ts";
import { messages } from "./messages.ts";
import { threadsPlugin } from "./plugin.ts";

type SessionRow = Extract<RailRow, { readonly kind: "workspace" }>;

/** A present session row's facts as the row alone tells them; `undefined` for another row. */
function sessionFacts(row: RailRow): SessionFacts | undefined {
	if (row.kind !== "workspace" || row.workspaceKind !== SessionWorkspace.name || row.presence.kind !== "present")
		return undefined;
	return { marks: row.presence.marks, attention: row.presence.attention, touchedAt: row.presence.touchedAt };
}

/** A session's group as its row alone tells it: the person's open requests aren't known here. */
function standing(facts: SessionFacts): Group {
	return groupOf(facts, undefined, Date.now());
}

/** An item on session rows where `offered`. */
function sessionAction(
	short: string,
	item: Pick<RailAction, "title" | "order" | "icon">,
	offered: (facts: SessionFacts, row: SessionRow) => boolean,
	run: (row: SessionRow, facts: SessionFacts, ctx: Context) => Promise<void>,
): RailAction {
	return {
		...item,
		id: threadsPlugin.id(short),
		appliesTo: (row) => {
			if (row.kind !== "workspace") return false;
			const facts = sessionFacts(row);
			return facts !== undefined && offered(facts, row);
		},
		run: async (row, ctx) => {
			const facts = sessionFacts(row);
			if (row.kind === "workspace" && facts !== undefined) await run(row, facts, ctx);
		},
	};
}

/** Wake from Snoozed or take back out of Settled. */
function backItem(from: "snoozed" | "settled"): RailAction {
	return sessionAction(
		from === "snoozed" ? "wake" : "unsettle",
		{
			title: messages.message(from === "snoozed" ? "wake" : "unsettle"),
			order: 70,
			icon: InboxIcon,
		},
		(facts) => filingOf(facts.marks).filed === from,
		(row, _facts, ctx) => giveBack(heldMarks(), row.workspace, Date.now(), ctx),
	);
}

export const ACTIONS: readonly RailAction[] = [
	backItem("snoozed"),
	backItem("settled"),
	sessionAction(
		"snooze",
		{ title: messages.message("snooze"), order: 71, icon: CalendarMonthIcon },
		() => true,
		// The sheet asks for the time; it opens once the menu closed (a menu is a sheet on a phone).
		async (row, facts) => {
			askAfterMenu({ session: row.workspace, name: row.name, failed: facts.attention === "failed" });
		},
	),
	sessionAction(
		"settle",
		{ title: messages.message("settle"), order: 72, icon: TaskAltIcon },
		// A run's answer would bring it straight back, so it can't be settled while its agent works.
		(facts) => standing(facts) !== "settled" && facts.attention !== "working",
		(row, facts, ctx) => settle(heldMarks(), row.workspace, facts, ctx),
	),
];
