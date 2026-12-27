// The Artifacts page kind (`artifacts.page`): one page an agent or a person makes, kept as a thing so a project's
// roles, sharing and listing reach it. Data only: every facet imports it.

import { type IdOf, obj, opt, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { artifactsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The largest page source, in UTF-16 code units. */
export const SOURCE_BYTES_MAX = 4 * 1024 * 1024;

/** How many revisions one page keeps; the oldest are dropped past this. */
export const REVISIONS_MAX = 20;

/** Page source: at most `SOURCE_BYTES_MAX` characters. */
export const PageSource = str({ max: SOURCE_BYTES_MAX });

/** The page kind's one view (the page itself). */
export const PageView = artifactsPlugin.view("page");

/**
 * A page: its source, its revisions and its share state arrive with the server facet. Read reads it; Write makes a
 * page and changes it.
 */
export const PageKind = artifactsPlugin.thing("page", {
	version: 1,
	make: { atLeast: participant },
	state: {},
	methods: {},
	events: {},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: [],
			atLeast: viewer,
		},
		write: {
			label: messages.message("tickWrite"),
			gives: [],
			atLeast: participant,
		},
	},
	/** The first source (empty when left out). */
	input: obj({ source: opt(PageSource) }),
});

/** A page's id: a thing of `PageKind`. */
export type PageId = IdOf<typeof PageKind>;

/** A page's id's schema (see `PageId`). */
export const PageId = str<PageId>();
