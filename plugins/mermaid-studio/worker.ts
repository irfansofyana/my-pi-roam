// The Mermaid Studio plugin on a session's worker: the diagram kind's own tools behind code mode (`make`, `read`,
// `write`, `edit`, through `thingTools`), and the direct tool `mermaid_render` that shows a Mermaid diagram in the
// transcript as its call's card. Writing a diagram's code updates every open studio at once (a live text).

import { bool, defineFacet, described, obj, opt, str, WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingHarness,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type ThingMentionWorker, thingMention } from "@earendil-works/pi-roam/v1/worker/mentions";
import { DiagramCode, DiagramEdits, DiagramId, DiagramKind } from "./contract.ts";
import { RENDER_TOOL } from "./tools.ts";

/** Where a diagram's id comes from, as the tools' descriptions say it. */
const DIAGRAM_FROM = "`diagram` from `pi__things__workspace__things` (a row's `thing`) or a make's answer";

/**
 * What a diagram named in a message tells the agents: its code as it is then. What is past the message's budget is cut, and
 * said, by Pi Roam.
 */
export const expandDiagram: NonNullable<ThingMentionWorker<typeof DiagramKind>["expand"]> = async (
	diagram,
	_budget,
	ctx,
) => {
	const read = withTicks(diagram, "read");
	if (read === undefined) return { kind: "unavailable" };
	const { code } = await read.readText({}, ctx);
	return { kind: "expanded", content: [{ type: "text", text: code === "" ? "(empty)" : code }] };
};

export default defineFacet((_host, self) => {
	thingTools(self, DiagramKind, {
		description: "Mermaid diagrams: Mermaid code people and agents edit together, drawn in the studio.",
		tools: ({ here }) => [make(here), read(), write(), edit()],
	});
	thingHarness(self, DiagramKind, () => ({
		description: "Mermaid Studio: draw a Mermaid diagram in the transcript with the direct tool `mermaid_render`.",
		instructions:
			"`mermaid_render` is a direct tool, not a script tool: it draws a Mermaid diagram (Mermaid 12 syntax) inline " +
			"in the chat, as its call's card, with the code one press away. Use it to show a diagram while answering. " +
			"`mermaid_render({ code, title? })` takes the Mermaid source.",
		tools: [renderTool()],
	}));
	thingMention(self, DiagramKind, { expand: expandDiagram });
});

/** `mermaid_studio__diagram__make`: makes a Mermaid diagram, starting from `code`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			"Makes a Mermaid diagram thing, starting from `code` (left out: empty), in your session, or in a place " +
			`(${WORKSPACE_FROM}). Diagrams the person finds in the Mermaid rail section live in the root place (Global). ` +
			`Answers \`{ diagram }\`. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: opt(WorkspaceId),
			name: str({ min: 1, max: 200 }),
			code: opt(DiagramCode),
		}),
		structuredOutputSchema: obj({ diagram: DiagramId }),
		execute: async ({ workspace, name, ...input }, _api, context) =>
			answered({
				diagram: await chord((ctx) => makeAsAgents(here, workspace, DiagramKind, { name, input }, ctx), context),
			}),
	});
}

/** `mermaid_studio__diagram__read`: reads a diagram's code. */
function read() {
	return defineTool({
		name: "read",
		description: `Reads a Mermaid diagram's code (${DIAGRAM_FROM}). Answers \`{ code }\`.`,
		parameters: obj({ diagram: DiagramId }),
		structuredOutputSchema: obj({ code: str() }),
		execute: async ({ diagram }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const thing = await getThingWith(DiagramKind, diagram, "read", ctx);
					return await thing.readText({}, ctx);
				}, context),
			),
	});
}

/** `mermaid_studio__diagram__write`: sets a diagram's whole code. */
function write() {
	return defineTool({
		name: "write",
		description: `Sets a Mermaid diagram's whole code (${DIAGRAM_FROM}), merged with whoever types. Answers \`{ ok: true }\`.`,
		parameters: obj({ diagram: DiagramId, code: DiagramCode }),
		structuredOutputSchema: obj({ ok: bool() }),
		execute: async ({ diagram, code }, _api, context) => {
			await chord(async (ctx) => {
				const thing = await getThingWith(DiagramKind, diagram, "write", ctx);
				await thing.writeText({ code }, ctx);
			}, context);
			return answered({ ok: true });
		},
	});
}

/** `mermaid_studio__diagram__edit`: exact replacements in a diagram's code. */
function edit() {
	return defineTool({
		name: "edit",
		description:
			`Replaces exact text in a Mermaid diagram's code (${DIAGRAM_FROM}): each \`old\` must occur in the code exactly ` +
			"once; the replacements apply in order, merged with whoever types. Answers `{ ok: true }`.",
		parameters: obj({ diagram: DiagramId, edits: DiagramEdits }),
		structuredOutputSchema: obj({ ok: bool() }),
		execute: async ({ diagram, edits }, _api, context) => {
			await chord(async (ctx) => {
				const thing = await getThingWith(DiagramKind, diagram, "write", ctx);
				await thing.edit({ edits }, ctx);
			}, context);
			return answered({ ok: true });
		},
	});
}

/** `mermaid_render`: draws a Mermaid diagram in the transcript as the call's card. */
function renderTool() {
	return defineTool({
		name: RENDER_TOOL,
		description:
			"Draws a Mermaid diagram (Mermaid 12 syntax: flowchart, sequence, class, state, er, gantt, pie, journey, " +
			"mindmap, timeline, gitGraph, quadrant, sankey, …) inline in the chat, as its call's card, with its code one " +
			"press away. Use it to show a diagram while answering. `code`: the Mermaid source; `title`: an optional " +
			"title shown above it. Answers a short note; the person sees the rendered diagram.",
		parameters: obj({
			code: described(DiagramCode, "The Mermaid source code to draw."),
			title: opt(described(str({ min: 1, max: 200 }), "An optional title shown above the diagram.")),
		}),
		direct: true,
		replay: "safe",
		execute: async (args) => ({
			output: [{ type: "text", text: "Drew the Mermaid diagram in the chat (its card shows the picture)." }],
			details: { code: args.code, ...(args.title === undefined ? {} : { title: args.title }) },
		}),
	});
}
