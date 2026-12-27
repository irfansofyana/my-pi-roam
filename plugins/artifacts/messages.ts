// The Artifacts plugin's texts people read: its kind's title, its one view, and the two ticks a person may take.

import { artifactsPlugin } from "./plugin.ts";

/** The Artifacts plugin's texts, by key. */
export const messages = artifactsPlugin.messages({
	en: {
		kindTitle: "Artifact page",
		view: "Page",
		tickRead: "Read the page",
		tickWrite: "Change the page",
		paneTitle: "Artifact",
		pickTitle: "Artifacts",
		pickHint: "Pick a page to open it beside the chat.",
		noPages: "No pages yet — make one to start.",
		newPage: "New page",
		newPageName: "Untitled page",
		backToList: "All pages",
		refresh: "Refresh",
		edit: "Edit",
		version: "Version",
		cardMade: "Made an artifact page",
		cardMaking: "Making an artifact page",
		cardWrote: "Updated an artifact page",
		cardWriting: "Updating an artifact page",
		save: "Save",
		cancel: "Cancel",
		download: "Download",
		loading: "Loading…",
		libraryTitle: "Artifacts",
		search: "Search titles",
		place: "Place",
		everyPlace: "Every place",
		sharedOnly: "Shared only",
		shared: "shared",
		newIn: "New in",
		globalPlace: "Global",
	},
});
