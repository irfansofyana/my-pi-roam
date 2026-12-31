// The GenUI plugin's texts, in English.

import { genuiPlugin } from "./plugin.ts";

/** The GenUI plugin's texts, by key. */
export const messages = genuiPlugin.messages({
	en: {
		// Settings: the tools' switches
		toolsTitle: "GenUI",
		toolsNote: "Forms and charts agents put in the chat. A switch applies here and to every place below.",
		toolsHidden: "Disabled here: agents here and below get no forms or charts.",
		toolForm: "Ask with a form",
		toolFormLine: "Ask for several things at once; the agent waits for the answers.",
		toolChart: "Draw a chart",
		toolChartLine: "Draw a bar or line chart in the chat.",
		// The form
		formTitle: "Form",
		send: "Send",
		skip: "Skip",
		pickRecommended: "Use the recommended",
		sendHint: "Press Ctrl or ⌘ and Enter to send",
		optionKey: (number: number) => `Press ${number} to pick it`,
		optional: "optional",
		recommended: "Recommended",
		yes: "Yes",
		no: "No",
		note: "Anything else?",
		skipped: "Skipped.",
		closed: "This form is closed.",
		otherAnswered: "Someone else answered this form.",
		// The tools' cards
		cardAsked: "Asked with a form",
		cardAsking: "Waiting for the form",
		cardDrew: "Drew a chart",
		cardDrawing: "Drawing a chart",
		// A folded run of calls: the first of its line, or after others
		cardAskedFirst: (count: number) => (count === 1 ? "Asked with a form" : `Asked with ${count} forms`),
		cardAskedLater: (count: number) => (count === 1 ? "asked with a form" : `asked with ${count} forms`),
		cardDrewFirst: (count: number) => (count === 1 ? "Drew a chart" : `Drew ${count} charts`),
		cardDrewLater: (count: number) => (count === 1 ? "drew a chart" : `drew ${count} charts`),
		showTable: "Table",
		showChart: "Chart",
		saveWidget: "Save as widget",
		openWidget: "Open widget",
		unitIn: (unit: string) => `in ${unit}`,
	},
});
