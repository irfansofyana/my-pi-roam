// The Artifacts page kind (`artifacts.page`): one page an agent or a person makes, kept as a thing so a project's
// roles, sharing and listing reach it. Data only: every facet imports it.

import {
	arr,
	bool,
	EpochMs,
	type IdOf,
	int,
	method,
	obj,
	opt,
	participant,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { artifactsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The largest page source, in UTF-16 code units. */
export const SOURCE_BYTES_MAX = 4 * 1024 * 1024;

/** How many revisions one page keeps; the oldest are dropped past this. */
export const REVISIONS_MAX = 20;

/**
 * Page source as it travels: at most twice the cap, so a write just over `SOURCE_BYTES_MAX` still reaches the store and
 * is refused there with the limit named, instead of failing a schema check with no size in it.
 */
export const PageSource = str({ max: SOURCE_BYTES_MAX * 2 });

/** One revision of a page: its number, when it was written, by whom, and the source it holds. */
export const RevisionRow = obj({
	version: int({ min: 1 }),
	writtenAt: EpochMs,
	author: str(),
	source: str(),
});

/** A page's revisions, the newest first. */
export const RevisionRows = arr(RevisionRow);

/** What a page reads now: its newest source and that revision's number. */
export const PageRead = obj({ source: str(), version: int({ min: 1 }) });

/** What a save answers: the revision it wrote. */
export const PageWritten = obj({ version: int({ min: 1 }) });

/** How a shared page is pinned: `latest`, or one revision by its number. */
export const SharePin = str({ max: 16 });

/** A page's share state: off, or on with its slug and pin. */
export const ShareState = obj({ on: bool(), slug: opt(str()), pin: opt(str()) });

/** What publishing answers: the page's slug. */
export const SharePublished = obj({ slug: str() });

/**
 * A page's summary, for a list beside it: how many revisions it has had, the newest save's time and author, and its
 * share state. Read where its source is read, so a listing costs one call per page and no revision is carried.
 */
export const PageStats = obj({
	/** How many revisions the page has had; `0` while it has none. */
	versions: int({ min: 0 }),
	/** When the newest revision was written, if there is one. */
	savedAt: opt(EpochMs),
	/** Who wrote the newest revision: a person's or a session's key, or `unknown`. */
	savedBy: opt(str()),
	share: ShareState,
});

/** The library app's id: every page the reader can reach, across projects and Global. */
export const ArtifactsApp = artifactsPlugin.app("library");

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
	methods: {
		/** The source now, whole, with its revision's number. */
		readSource: method(obj({}), PageRead),
		/** The page's revision count, its newest save and its share state; what a list shows beside it. */
		stats: method(obj({}), PageStats),
		/** Writes a whole new source as the next revision; refused against a moved `expectedVersion`. */
		writeSource: method(obj({ source: PageSource, expectedVersion: opt(int({ min: 1 })) }), PageWritten),
		/** The page's revisions, the newest first. */
		revisions: method(obj({}), RevisionRows),
		/** Makes revision `version` current again, written as a new revision. Refused when there is none. */
		restore: method(obj({ version: int({ min: 1 }) }), PageWritten),
		/** Shares the page through a stable link, pinned to `latest` or one revision; answers its slug. */
		publish: method(obj({ pin: opt(SharePin) }), SharePublished),
		/** Stops sharing; the slug is kept for when it is published again. */
		unpublish: method(obj({})),
		/** The page's share state. */
		shareState: method(obj({}), ShareState),
	},
	events: {},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["readSource", "revisions", "stats"],
			atLeast: viewer,
		},
		write: {
			label: messages.message("tickWrite"),
			gives: ["writeSource", "restore"],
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
/** One shared page as the store lists it: which page, its slug, and how it is pinned. */
export const ShareRow = obj({ page: PageId, slug: str(), pin: str() });
