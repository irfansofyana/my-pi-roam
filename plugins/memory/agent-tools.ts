// The memory tools kind's own tools for a session's agents (target §6): `config`, `switch` and `configure`, given
// while the `manage` switch is on where the kind's thing is in effect (`managedTools`). A switch or a change writes
// in the value's transaction, so a script's changes all hold at once.

import { bool, obj } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	type KindToolsDeclaration,
	managedTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Approval, Disabled, MemorySwitch, MemoryToolsId, MemoryToolsKind, MemoryToolsValues } from "./contract.ts";

/** Where a memory tools thing's id comes from, as the tools' descriptions say. */
const TOOLS_FROM = "`thing` from `pi__things__workspace__things` or a make's answer";

/** The kind's namespace instructions, on demand (`api("memory__tools")`). */
export const MEMORY_INSTRUCTIONS =
	"`add`, `patch`, `remove`, `search` and `list` act on a memory store (`memory.memory`); `store` comes from " +
	'`pi__things__workspace__things({ kind: "memory.memory" })`, and leaving it out uses the nearest store.';

/** The memory tools kind's own tools for the agents, as `thingTools` takes them. */
export const MEMORY_TOOLS_DECLARATION: KindToolsDeclaration = {
	description:
		"Memory: durable notes and preferences the agents save across sessions, staged as drafts for people to review.",
	instructions: MEMORY_INSTRUCTIONS,
	tools: (objects) => managedTools(objects.here, MemoryToolsKind, [config(), switchOne(), configure()]),
};

/** What `config` answers: the switches off and the approval mode. */
const Config = obj({ disabled: Disabled, approval: Approval });

/** `config`: the switches off and the approval mode of a memory tools thing. */
function config() {
	return defineTool({
		name: "config",
		description: `Reads which memory tools are switched off and the approval mode (${TOOLS_FROM}).`,
		parameters: obj({ thing: MemoryToolsId }),
		structuredOutputSchema: Config,
		replay: "safe",
		execute: async ({ thing }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const read = await getThingWith(MemoryToolsKind, thing, "read", ctx);
					return { disabled: read.disabled.value, approval: read.approval.value };
				}, context),
			),
	});
}

/** `switch`: one memory tool switched on or off, the others kept. */
function switchOne() {
	return defineTool({
		name: "switch",
		description:
			`Switches one memory tool (\`add\`, \`patch\`, \`remove\`, \`search\`, \`list\`, or \`manage\`) on or off in ` +
			`memory tools you may edit (${TOOLS_FROM}); the other switches stay. Answers \`{ disabled }\`.`,
		parameters: obj({ thing: MemoryToolsId, tool: MemorySwitch, on: bool() }),
		structuredOutputSchema: obj({ disabled: Disabled }),
		execute: async ({ thing, tool, on }, _api, context) =>
			answered({
				disabled: await chord(
					async (ctx) => (await getThingWith(MemoryToolsKind, thing, "edit", ctx)).switchTool({ tool, on }, ctx),
					context,
				),
			}),
	});
}

/** `configure`: the approval mode changed, the switches kept. */
function configure() {
	return defineTool({
		name: "configure",
		description:
			`Changes the approval mode of memory tools you may edit (${TOOLS_FROM}): \`review\` drafts writes for a ` +
			"person, `auto` saves directly, `off` refuses agent writes. Answers the values now.",
		parameters: obj({ thing: MemoryToolsId, approval: Approval }),
		structuredOutputSchema: MemoryToolsValues,
		execute: async ({ thing, approval }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(MemoryToolsKind, thing, "edit", ctx)).configure({ approval }, ctx),
					context,
				),
			),
	});
}
