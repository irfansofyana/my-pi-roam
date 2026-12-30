// The Artifacts page kind (`artifacts.page`): one page an agent or a person makes, kept as a thing so a project's
// roles, sharing and listing reach it. Data only: every facet imports it.

import {
	arr,
	bool,
	defineSummary,
	EpochMs,
	type IdOf,
	int,
	method,
	nullable,
	obj,
	oneOf,
	opt,
	participant,
	Server,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { messages } from "./messages.ts";
import { artifactsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The largest page source, in UTF-16 code units. */
export const SOURCE_BYTES_MAX = 4 * 1024 * 1024;

/** How many revisions one page keeps; past this, steps inside a run of saves go first (`thinning.ts`). */
export const REVISIONS_MAX = 20;

/**
 * Page source as it travels: at most twice the cap, so a write just over `SOURCE_BYTES_MAX` still reaches the store and
 * is refused there with the limit named, instead of failing a schema check with no size in it.
 */
export const PageSource = str({ max: SOURCE_BYTES_MAX * 2 });

/** The largest Markdown page, in UTF-8 bytes. */
export const MARKDOWN_BYTES_MAX = 2 * 1024 * 1024;

/**
 * What a page's source is. `markdown`: one live text people and agents type into at once, kept as it is typed. `html`:
 * one self-contained document drawn in a sandboxed frame, saved whole.
 */
export const PageFormat = oneOf("markdown", "html");

/** What a page's source is (see `PageFormat`). */
export type PageFormat = Static<typeof PageFormat>;

/** A Markdown page's live text: its members `text`, `textOpen`, `textEdit`, `textSelect`, `textCursors`. */
export const PageText = artifactsPlugin.text("text");

/** An exact replacement in a page's source now: `old` occurs in it exactly once. */
export const PageEdit = obj({ old: str({ min: 1, max: SOURCE_BYTES_MAX }), new: str({ max: SOURCE_BYTES_MAX }) });

/** The replacements of one edit, applied in order. */
export const PageEdits = arr(PageEdit, { min: 1, max: 100 });

/** One revision of a page as a list shows it: its number, when it was written and by whom; never its source. */
export const RevisionRow = obj({
	version: int({ min: 1 }),
	writtenAt: EpochMs,
	author: str(),
});

/** A page's revisions, the newest first. */
export const RevisionRows = arr(RevisionRow);

/** A page's source, its revision's number and its format. */
export const PageRead = obj({ source: str(), version: int({ min: 1 }), format: PageFormat });

/** What a save answers: the revision it wrote. */
export const PageWritten = obj({ version: int({ min: 1 }) });

/** How a shared page is pinned: `latest`, or one revision by its number. */
export const SharePin = str({ max: 16 });

/** A page's share state: off, or on with its slug and pin. */
export const ShareState = obj({ on: bool(), slug: opt(str()), pin: opt(str()) });

/** A page's share state (see `ShareState`). */
export type ShareState = Static<typeof ShareState>;

/** What a page is now, live for everyone who has it open: its format, its newest revision's number, its share state. */
export const PageNow = obj({ format: PageFormat, version: int({ min: 1 }), share: ShareState });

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

/** A page's summary as lists read it. */
const Summary = obj({ version: int({ min: 1 }), savedBy: str(), shared: bool(), format: opt(PageFormat) });

/**
 * What every list shows of a page: its newest revision, who wrote it, whether it is shared, and its format (none on a
 * page last saved under version 1, which had no format).
 */
export const PageSummary = defineSummary({
	version: 2,
	schema: Summary,
	fields: ["version"],
	migrate: (old) => old as Static<typeof Summary>,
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
	state: { now: PageNow, ...PageText.state },
	summary: PageSummary,
	methods: {
		/**
		 * The source whole, with its revision's number and format: revision `version`, or what the page holds now. A
		 * Markdown page's text is kept as a revision first when it was typed in since the last one, so the number names
		 * exactly the source answered.
		 */
		readSource: method(obj({ version: opt(int({ min: 1 })) }), PageRead),
		/** A one-time address showing revision `version` (the newest when left out) of an HTML page in a sandboxed frame. */
		frame: method(obj({ version: opt(int({ min: 1 })) }), obj({ version: int({ min: 1 }), url: str() })),
		/** The page's revision count, its newest save and its share state; what a list shows beside it. */
		stats: method(obj({}), PageStats),
		/**
		 * Writes a whole new source as the next revision. An HTML page refuses a moved `expectedVersion`. A Markdown page
		 * merges instead: only what changed from revision `expectedVersion` (from the text now, left out) is applied.
		 */
		writeSource: method(obj({ source: PageSource, expectedVersion: opt(int({ min: 1 })) }), PageWritten),
		/** Applies exact replacements to the source now, all or none, as the next revision. */
		edit: method(obj({ edits: PageEdits }), PageWritten),
		/** Sets the task on line `line` (from 0), reading `text`, of a Markdown page to `done`. Its version comes with `keep`. */
		tick: method(obj({ line: int({ min: 0 }), text: str({ min: 1 }), done: bool() })),
		/** Keeps a Markdown page's text now as a revision, if it changed since the newest. */
		keep: method(obj({}), PageWritten),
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
		...PageText.methods,
	},
	events: { ...PageText.events },
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["now", "readSource", "frame", "revisions", "stats", "shareState", ...PageText.reads],
			atLeast: viewer,
		},
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "writeSource", "edit", "tick", "keep", "restore", "publish", "unpublish", ...PageText.writes],
			atLeast: participant,
		},
	},
	/** The first source (empty when left out) and what it is (left out: HTML for a whole HTML document, else Markdown). */
	input: obj({ source: opt(PageSource), format: opt(PageFormat) }),
});

/**
 * Everything the library lists at or below a place, what its sessions made too, the last changed first: artifact pages
 * and Pi Roam's own Markdown documents, HTML widgets and canvas boards. Each opens in its own plugin's view; the library
 * only finds them.
 */
export const AllMade = artifactsPlugin.selection("all", {
	kinds: [PageKind, DocumentKind, WidgetKind, BoardKind],
	depth: "everything",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** A page's id: a thing of `PageKind`. */
export type PageId = IdOf<typeof PageKind>;

/** A page's id's schema (see `PageId`). */
export const PageId = str<PageId>();
/** One shared page as the store lists it: which page, its slug, and how it is pinned. */
export const ShareRow = obj({ page: PageId, slug: str(), pin: str() });

/** A slug, as a shared page's link carries it. */
export const ShareSlug = str({ pattern: "^[a-z2-7]{12}$" });

/**
 * The page a link's slug names, live: which page and its pin, or none while it isn't shared. Owners of the Pi alone
 * hold it, whatever role anyone has on the page; the page itself is then read as the caller's own Read gives it.
 */
export const SharedLink = artifactsPlugin.remote("shared-link", {
	version: 1,
	params: { slug: ShareSlug },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { shared: nullable(obj({ page: PageId, pin: SharePin })) },
	methods: {},
});

/** The app a shared page's link opens: the page alone, not listed among the Pi's apps. */
export const SharedApp = artifactsPlugin.app("shared");

/** The address of the shared page `slug` on this Pi, from its origin. */
export function sharedPath(slug: string): string {
	return `/-/${slug}?app=${SharedApp}`;
}
