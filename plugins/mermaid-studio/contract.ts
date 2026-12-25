// The Mermaid Studio diagram kind (`mermaid-studio.diagram`): a Mermaid diagram the agents and people write: one live
// text several people and agents edit at once. Data only: every facet imports it.

import { arr, editor, type IdOf, method, nul, obj, opt, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { mermaidStudioPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The largest diagram's code, in UTF-16 code units. */
export const DIAGRAM_CHARS_MAX = 200_000;

/** Mermaid code: at most `DIAGRAM_CHARS_MAX` characters. */
export const DiagramCode = str({ max: DIAGRAM_CHARS_MAX });

/** Exact replacements in a diagram's code now: `old` occurs in it exactly once. */
export const DiagramEdit = obj({
	old: str({ min: 1, max: DIAGRAM_CHARS_MAX }),
	new: str({ max: DIAGRAM_CHARS_MAX }),
});

/** How many replacements one edit takes. */
export const DIAGRAM_EDITS_MAX = 100;

/** The replacements of one edit, applied in order: 1 to `DIAGRAM_EDITS_MAX`. */
export const DiagramEdits = arr(DiagramEdit, { min: 1, max: DIAGRAM_EDITS_MAX });

/** The diagram's shared text: its members `text`, `textOpen`, `textEdit`, `textSelect`, `textCursors`. */
export const DiagramText = mermaidStudioPlugin.text("text");

/** The diagram kind's one view (`mermaid-studio.diagram`, the studio). */
export const DiagramView = mermaidStudioPlugin.view("diagram");

/**
 * A Mermaid diagram: its live code. Read follows it (the text's reading members) and reads it whole (`readText`);
 * Write includes Read and edits it: typing (the text's write members), a whole new code (`writeText`, applied as the
 * one stretch that differs) or exact replacements (`edit`), each merged with whoever types.
 */
export const DiagramKind = mermaidStudioPlugin.thing("diagram", {
	version: 1,
	make: { atLeast: editor },
	state: { ...DiagramText.state },
	methods: {
		/** The code now, whole. */
		readText: method(obj({}), obj({ code: str() })),
		/** Writes a whole new code, applied as the one stretch that differs, merged with whoever types. */
		writeText: method(obj({ code: DiagramCode }), nul()),
		/** Applies `edits` in order to the code now, each `old` occurring exactly once in it. */
		edit: method(obj({ edits: DiagramEdits }), nul()),
		...DiagramText.methods,
	},
	events: { ...DiagramText.events },
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["readText", ...DiagramText.reads],
			atLeast: viewer,
		},
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "writeText", "edit", ...DiagramText.writes],
			atLeast: participant,
		},
	},
	/** The first code (empty when left out). */
	input: obj({ code: opt(DiagramCode) }),
});

/** A diagram's id: a thing of `DiagramKind`. */
export type DiagramId = IdOf<typeof DiagramKind>;

/** A diagram's id's schema (see `DiagramId`). */
export const DiagramId = str<DiagramId>();
