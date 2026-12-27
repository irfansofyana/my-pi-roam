// The Artifacts plugin's texts people read: its kind's title, its one view, and the two ticks a person may take.

import { artifactsPlugin } from "./plugin.ts";

/** The Artifacts plugin's texts, by key. */
export const messages = artifactsPlugin.messages({
	en: {
		kindTitle: "Artifact page",
		view: "Page",
		tickRead: "Read the page",
		tickWrite: "Change the page",
	},
});
