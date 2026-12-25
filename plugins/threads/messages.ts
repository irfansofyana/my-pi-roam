// The threads plugin's texts people read: the sidebar's tabs and groups, the snooze sheet, and the row menu's filing
// actions.

import { threadsPlugin } from "./plugin.ts";

/** The threads plugin's texts, by key. */
export const messages = threadsPlugin.messages({
	en: {
		rail: "Sessions and threads",
		views: "Sidebar views",
		threads: "Threads",
		projects: "Projects",
		new: "New",
		newAny: "New thing…",
		// The sidebar's groups.
		pinned: "Pinned",
		inbox: "Inbox",
		working: "Working",
		snoozed: "Snoozed",
		settled: "Settled",
		archived: "Archived",
		more: "Load more",
		emptyInbox: "Nothing waiting on you.",
		emptyArchived: "Nothing archived.",
		unavailable: "Not available here.",
		loadFailed: "Couldn't load sessions.",
		restore: "Restore and open",
		// A session row's menu items.
		snooze: "Snooze…",
		wake: "Wake",
		settle: "Settle",
		unsettle: "Back to Inbox",
		// The snooze sheet.
		snoozeTitle: (name: string) => `Snooze ${name}`,
		snooze30m: "30 minutes",
		snooze1h: "1 hour",
		snoozeTomorrow: "Tomorrow at 9:00",
		snoozeNextMonday: "Next Monday at 9:00",
		snoozeIndefinite: "Indefinitely",
		snoozeIn: "In…",
		snoozeHoursTitle: "In hours",
		snoozeDaysTitle: "In days",
		snoozeHours: (count: number) => (count === 1 ? "In 1 hour" : `In ${count} hours`),
		snoozeDays: (count: number) => (count === 1 ? "In 1 day" : `In ${count} days`),
		snoozeCustom: "Custom date and time…",
		snoozeCustomTitle: "Custom date and time",
		snoozeCustomConfirm: "Snooze until then",
		snoozeBack: "Back",
		snoozeUnavailable: "Choose a time in the future.",
	},
});
