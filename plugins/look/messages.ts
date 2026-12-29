// The texts of the look that people read.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { lookPlugin } from "./plugin.ts";

const CENTS: Intl.NumberFormatOptions = { style: "currency", currency: "USD" };
/** Below a dollar: two digits that say something. */
const FRACTION: Intl.NumberFormatOptions = { ...CENTS, maximumSignificantDigits: 2 };
const dollars = (amount: number) => formatNumber(amount, amount === 0 || amount >= 1 ? CENTS : FRACTION);

export const messages = lookPlugin.messages({
	en: {
		commands: "Type / for commands",
		queue: (key: string) => `${key} to queue`,
		needsInput: "Needs your input",
		home: "Home",
		collapse: "Collapse sidebar",
		showContent: "Show content",
		showAll: "Show all things",
		hideThings: "Hide things",
		settings: "Settings",
		profile: (name: string) => `${name}, your settings`,
		thisDevice: "This device",
		scratch: "Scratch folder",
		branchLabel: (branch: string) => `Branch ${branch}: show the changes`,
		cost: "Cost, this session",
		costOf: (agent: string) => `Cost, ${agent}`,
		costInput: "Input",
		costOutput: "Output",
		costCacheRead: "Cache reads",
		costCacheWrite: "Cache writes",
		costLast: "Last answer",
		costAgents: "By agent",
		costSession: "Session",
		costMain: "Main",
		dollars,
	},
});
