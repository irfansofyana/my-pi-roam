// The learned skills tools kind's own tools for a session's agents (target §6): `config`, `switch` and `configure`,
// given while the `manage` switch is on where the kind's thing is in effect (`managedTools`).

import { bool, obj } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	type KindToolsDeclaration,
	managedTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Approval, Disabled, SkillSwitch, SkillToolsId, SkillToolsKind, SkillToolsValues } from "./contract.ts";

/** Where a tools thing's id comes from, as the tools' descriptions say. */
const TOOLS_FROM = "`thing` from `pi__things__workspace__things` or a make's answer";

/** The kind's namespace instructions, on demand (`api("learned_skills__tools")`). */
export const SKILL_INSTRUCTIONS =
	"`create`, `patch`, `view`, `list` and `remove` act on the learned skills store (`learned-skills.skills`); " +
	'`store` comes from `pi__things__workspace__things({ kind: "learned-skills.skills" })`, and leaving it out uses ' +
	"the nearest store or searches the place chain.";

/** The learned skills tools kind's own tools for the agents, as `thingTools` takes them. */
export const SKILL_TOOLS_DECLARATION: KindToolsDeclaration = {
	description: "Learned skills: procedures the agents saved from sessions, in SKILL.md format, loaded on demand.",
	instructions: SKILL_INSTRUCTIONS,
	tools: (objects) => managedTools(objects.here, SkillToolsKind, [config(), switchOne(), configure()]),
};

/** What `config` answers. */
const Config = obj({ disabled: Disabled, approval: Approval });

/** `config`: the switches off and the approval mode of a tools thing. */
function config() {
	return defineTool({
		name: "config",
		description: `Reads which learned skills tools are switched off and the approval mode (${TOOLS_FROM}).`,
		parameters: obj({ thing: SkillToolsId }),
		structuredOutputSchema: Config,
		replay: "safe",
		execute: async ({ thing }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const read = await getThingWith(SkillToolsKind, thing, "read", ctx);
					return { disabled: read.disabled.value, approval: read.approval.value };
				}, context),
			),
	});
}

/** `switch`: one tool switched on or off, the others kept. */
function switchOne() {
	return defineTool({
		name: "switch",
		description:
			`Switches one learned skills tool (\`create\`, \`patch\`, \`view\`, \`list\`, \`remove\`, or \`manage\`) on or ` +
			`off in tools you may edit (${TOOLS_FROM}); the other switches stay. Answers \`{ disabled }\`.`,
		parameters: obj({ thing: SkillToolsId, tool: SkillSwitch, on: bool() }),
		structuredOutputSchema: obj({ disabled: Disabled }),
		execute: async ({ thing, tool, on }, _api, context) =>
			answered({
				disabled: await chord(
					async (ctx) => (await getThingWith(SkillToolsKind, thing, "edit", ctx)).switchTool({ tool, on }, ctx),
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
			`Changes the approval mode of learned skills tools you may edit (${TOOLS_FROM}): \`review\` drafts writes ` +
			"for a person, `auto` saves directly, `off` refuses agent writes. Answers the values now.",
		parameters: obj({ thing: SkillToolsId, approval: Approval }),
		structuredOutputSchema: SkillToolsValues,
		execute: async ({ thing, approval }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(SkillToolsKind, thing, "edit", ctx)).configure({ approval }, ctx),
					context,
				),
			),
	});
}
