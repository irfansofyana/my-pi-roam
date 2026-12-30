// The Excalidraw plugin's kinds and names: a session's drawings (`excalidraw.drawings`), one thing per session, and the
// switch of its tools (`excalidraw.tools`). Data only: every facet imports it.

import {
	bool,
	editor,
	type IdOf,
	method,
	nul,
	obj,
	opt,
	participant,
	Server,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { excalidrawPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The direct tool that draws. */
export const DRAW_TOOL = "excalidraw_create_view";

/** The direct tool that answers how elements are written. */
export const GUIDE_TOOL = "excalidraw_read_me";

/** The direct tool that answers what the person changed in a drawing. */
export const EDITS_TOOL = "excalidraw_edits";

/** The switches: drawing, which takes the other two tools with it. */
export const EXCALIDRAW_SWITCHES = [DRAW_TOOL] as const;

/** The agent tools kind: drawing switched on or off per place; seeded in Pi. */
export const ExcalidrawToolsKind = excalidrawPlugin.thing("tools", toolSwitches(EXCALIDRAW_SWITCHES, "Excalidraw"));

/** The name a session's drawings thing is made with. */
export const DRAWINGS_NAME = "Excalidraw drawings";

/** The most characters one drawing's elements take, as JSON. */
export const ELEMENTS_MAX = 2_000_000;

/** The most characters one description of a person's changes takes. */
export const EDITS_MAX = 4_000;

/** A drawing's id: the hosted server's checkpoint id, by its own rule. */
export const DrawingId = str({ min: 1, max: 64, pattern: "^[a-zA-Z0-9_-]+$" });

/** Elements as the JSON text of an array. */
export const Elements = str({ min: 2, max: ELEMENTS_MAX });

/** A drawing as kept: its elements now, whether a person changed them, and what they changed, a line per sitting. */
export const Drawing = obj({ id: DrawingId, elements: Elements, edited: bool(), edits: str() });

/** A drawing as kept (see `Drawing`). */
export type Drawing = Static<typeof Drawing>;

/**
 * A session's drawings. Read answers the format guide and a drawing; Write draws, keeps a person's edits and uploads a
 * drawing for a link. Made by the session's agents (Editor there), as they first read the guide or draw.
 */
export const DrawingsKind = excalidrawPlugin.thing("drawings", {
	version: 1,
	make: { atLeast: editor },
	state: {},
	methods: {
		/** How elements are written, as the hosted server tells it. */
		guide: method(obj({}), str()),
		/** Drawing `id`, or the one tool call `call` drew; `null` when there is none. */
		drawing: method(obj({ id: opt(DrawingId), call: opt(str({ max: 200 })) }), union([Drawing, nul()])),
		/** Draws `elements` for tool call `call`: the new drawing's id, and the hosted server's tip when it has one. */
		draw: method(obj({ elements: Elements, call: str({ max: 200 }) }), obj({ id: DrawingId, tip: opt(str()) })),
		/** Keeps drawing `id`'s elements as a person left them. */
		save: method(obj({ id: DrawingId, elements: Elements }), nul()),
		/** Keeps what a person changed in drawing `id`: `view`'s newest words take the place of its earlier ones. */
		note: method(obj({ id: DrawingId, view: str({ min: 1, max: 64 }), text: str({ max: EDITS_MAX }) }), nul()),
		/** Uploads a drawing (Excalidraw's own file format) to excalidraw.com; its address. */
		share: method(obj({ json: str({ min: 2, max: ELEMENTS_MAX }) }), obj({ url: str() })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["guide", "drawing"], atLeast: viewer },
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "draw", "save", "note", "share"],
			atLeast: participant,
		},
	},
	input: obj({}),
});

/**
 * Where the app's page is, for one load: an address signed in as the caller. A frame without an origin carries no
 * sign-in of its own, and the Pi serves its routes to signed-in people alone. Apart from the drawings, because a
 * session's first drawing may show before its thing is made.
 */
export const AppAddress = excalidrawPlugin.remote("app-address", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { next: method(obj({}), obj({ url: str() })) },
});

/** A drawings thing's id. */
export type DrawingsId = IdOf<typeof DrawingsKind>;

/** A drawings thing's id's schema (see `DrawingsId`). */
export const DrawingsId = str<DrawingsId>();
