// The worker's part: it tells the server which pull requests the session is about, from the shell commands its agents
// ran (a script's nested ones too) and the links its people sent. It changes nothing the agents see.

import { type Context, contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	chord,
	defineExtension,
	GenerationTask,
	hook,
	ToolTask,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { SessionPulls } from "./contract.ts";
import { threadsPlugin } from "./plugin.ts";
import { pullsNamed, pullsRun } from "./pulls.ts";

const SHELLS: ReadonlySet<string> = new Set(["bash", "powershell"]);

/** The text of a message's content: the string itself, or each text block on its own line. */
function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.map((block) =>
			block !== null && typeof block === "object" && typeof (block as { text?: unknown }).text === "string"
				? (block as { text: string }).text
				: "",
		)
		.join("\n");
}

/** A shell call's output: a structured `output` if the tool gave one, else the text of its content. */
function outputOf(result: { readonly output?: unknown; readonly structuredOutput?: unknown }): string {
	const structured = result.structuredOutput;
	if (
		structured !== null &&
		typeof structured === "object" &&
		typeof (structured as { output?: unknown }).output === "string"
	) {
		return (structured as { output: string }).output;
	}
	return textOf(result.output);
}

export default defineFacet((host) => {
	contribute(host, threadsPlugin.id("agent"), (part) => {
		const { session } = part.registry(WorkerRuntime).value;
		const harness = part.registry(SessionHarness);
		const tell = async (
			conversation: ConversationId,
			{ urls, changed }: { readonly urls: readonly string[]; readonly changed: boolean },
			context: Context,
		) => {
			if (urls.length === 0 && !changed) return;
			const location = await harness.value?.location(conversationKey(conversation), context);
			if (location === undefined) return;
			const args = { urls: urls.slice(0, 50), machine: location.machine, changed };
			await chord(async (ctx) => (await ctx.get(SessionPulls, { session })).found(args, ctx), context);
		};
		part.contribute(HarnessPlugins, [
			defineExtension({
				name: threadsPlugin.id("session"),
				hooks: [
					hook(ToolTask, {
						afterTool: async (call, result, api, context) => {
							const script = call.arguments.command;
							if (SHELLS.has(call.name) && typeof script === "string")
								await tell(api.conversationId, pullsRun(script, outputOf(result)), context);
							return undefined;
						},
					}),
					hook(GenerationTask, {
						beforeRequest: async ({ messages }, api, context) => {
							const last = messages.at(-1);
							if (last?.role === "user")
								await tell(
									api.conversationId,
									{ urls: pullsNamed(textOf(last.content)), changed: false },
									context,
								);
							return undefined;
						},
					}),
				],
			}),
		]);
	});
});
