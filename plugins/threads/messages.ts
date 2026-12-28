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
		searchThreads: "Search",
		searchProjects: "Search projects",
		new: "New",
		newAny: "New thing…",
		// The sidebar's groups.
		needs: "Needs you",
		pinned: "Pinned",
		open: "Open",
		working: "Working",
		snoozed: "Snoozed",
		settled: "Settled",
		archived: "Archived",
		more: "Load more",
		emptyOpen: "No open sessions.",
		unavailable: "Not available here.",
		loadFailed: "Couldn't load sessions.",
		// The chats in no project, on the Projects tab.
		recents: "Recents",
		showMore: (count: number) => `Show ${count} more`,
		showFewer: "Show fewer",
		// A folded project's row on the Projects tab.
		projectNeedsYou: (count: number) => (count === 1 ? "1 needs you" : `${count} need you`),
		projectFailed: (count: number) => `${count} failed`,
		projectWorking: (count: number) => `${count} working`,
		restore: "Restore and open",
		notPresent: "Not present in this session.",
		// A session row's status words.
		needsYou: "Needs you",
		failed: "Failed",
		workingStatus: "Working",
		done: "Done",
		markWorking: "Working",
		markUnread: "Unread",
		markFailed: "Failed",
		markFailedWhy: (reason: string) => `Failed: ${reason}`,
		wakesAt: (time: string) => `Wakes ${time}`,
		snoozedIndefinitely: "Snoozed",
		otherMachine: "Other machine",
		// Pull request states.
		pullOpen: "Open",
		pullDraft: "Draft",
		pullMerged: "Merged",
		pullClosed: "Closed",
		// A session row's menu items.
		snooze: "Snooze…",
		snoozeShort: "Snooze",
		wake: "Wake",
		settle: "Settle",
		unsettle: "Reopen",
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
