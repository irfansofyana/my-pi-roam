// The Mermaid Studio plugin on the server: the diagram kind over its live text (`DiagramText`, kept by the base: one
// per diagram, persisted as it changes, retired with the diagram). The things layer makes, links, admits and deletes
// diagrams. A make's first code is the text's before the commit that makes the diagram (`making`).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { DIAGRAM_CHARS_MAX, DiagramKind, DiagramText } from "./contract.ts";
import { mermaidStudioPlugin } from "./plugin.ts";

/** Every diagram's live text, bounded by `DIAGRAM_CHARS_MAX` UTF-16 code units. */
const Text = mermaidStudioPlugin.textServer(DiagramKind, DiagramText, { maxLength: DIAGRAM_CHARS_MAX });

export default defineFacet((host) => {
	thingServer(host, DiagramKind, {
		texts: [Text],
		implement: ({ thing, caller, self }) => {
			const text = Text.at(self, thing, caller);
			return {
				...text.members,
				readText: async (_args, ctx) => ({ code: (await text.read(ctx)).text }),
				writeText: async ({ code }, ctx) => {
					await text.setText(code, ctx);
					return null;
				},
				edit: async ({ edits }, ctx) => {
					await text.replace(edits, ctx);
					return null;
				},
			};
		},
		/** A new diagram's first code (empty when the make gave none), before the commit that makes it. */
		making: async ({ thing, input }, ctx) => {
			await Text.start(thing, input.code ?? "", ctx);
		},
	});
});
