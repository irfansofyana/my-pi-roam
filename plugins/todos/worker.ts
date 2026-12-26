// The Todos plugin on a session's worker: the direct `update_todos` tool and a short prompt section asking for it,
// given through the todos tools kind (`todos.tools`, an AgentTools kind seeded in Pi). A place can switch the tool off
// in Agent tools; then the tool and its prompt section are not given. `update_todos` validates the steps (non-blank
// text, at most one `in_progress`, a note on every `blocked` step), writes one conversation's whole list into the
// session's toxd list thing (`todos.list`), making it on the first call, and names the revision in its answer so a
// caller can pass `expectedRevision` to guard against overwriting a newer list. The card reads that thing live and
// follows the conversation's run state, so it works whatever way the call was made (direct or inside a code script).
// Completion is explicit: an unfinished `in_progress` step stays so when the run ends and is never completed by itself.

import {
	type Ctx,
	defineFacet,
	described,
	forbidden,
	int,
	invalid,
	obj,
	opt,
	type PiRoamPrincipal,
	ThingsList,
	type Watchable,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	defineTool,
	getThingWith,
	inEffectAt,
	makeAsAgents,
	type SessionObjects,
	switchesTools,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	TODO_LIST_THING_NAME,
	TODO_SWITCHES,
	TODOS_MAX,
	type TodoListId,
	TodoListKind,
	TodoSteps,
	TodoToolsKind,
	UPDATE_TODOS_TOOL,
} from "./contract.ts";

/** What the prompt section tells the agent: when and how to use `update_todos`; plain English, never messages. */
const TODOS_GUIDE =
	"Todo list: for work with 2 or more distinct steps, call `update_todos` before you start, with the whole short " +
	"list (3 to 6 steps, a few words each, statuses `pending`, `in_progress`, `blocked` or `completed`). Keep one step " +
	"`in_progress` while you work; send the whole list again the moment a step starts and the moment it finishes, and " +
	"add or update steps as the work changes. A `blocked` step needs a `note` saying what it waits for; an " +
	"`in_progress` step may carry a `note` saying how it is going. Mark a step `completed` only when it really is " +
	"done, and never infer completion from stopping: an unfinished `in_progress` step shows `agent idle` after your " +
	"run ends. The person sees the list live in a small Todos card in the chat; a list from an earlier run is hidden " +
	"while your new run works, so when a request replaces the old list, call `update_todos` with the new list (or an " +
	"empty list to clear it) before you start. Call `update_todos` directly when you can. Skip it for quick answers " +
	"and one-step changes.";

/** The tool's description: what the person sees and how its arguments are read. */
const UPDATE_TODOS_DESCRIPTION =
	"Sets the todo list the person sees in a small card in the chat: a loading circle on the `in_progress` step, a " +
	"hollow circle on the steps to come, `!` on a blocked step, and the completed count. Send the whole list every " +
	"time: `steps` in order, each with `text` (a few words in the person's language), `status` (`pending`, " +
	"`in_progress`, `blocked` or `completed`) and an optional `note` (`blocked` requires one saying what it waits for; " +
	"an `in_progress` step's note is shown as its progress). At most one step may be `in_progress`; a blocked step " +
	"without a note or a blank text is refused. Answers name the list's revision: pass it as `expectedRevision` on " +
	"your next call to be refused instead of overwriting a list someone changed meanwhile. Use it for work with 2 or " +
	"more distinct steps: call it before you start with a short plan (3 to 6 steps), keep one step `in_progress` while " +
	"you work, and call it again the moment a step starts or finishes. Mark a step `completed` only when it is done; " +
	"an unfinished `in_progress` step stays so when the run ends (the card shows `agent idle`). A list from an earlier " +
	"run is hidden while a new run works: when a request replaces the old list, call `update_todos` with the new list " +
	"before you start (or an empty list to clear it). Prefer calling it directly. Skip it for quick questions and " +
	"one-step changes. An empty `steps` list clears the card.";

/** What the tool takes: the whole list, and optionally the revision it was written from. */
const UpdateTodos = obj({
	steps: described(TodoSteps, `The whole todo list in order (at most ${TODOS_MAX} steps). Empty clears the card.`),
	expectedRevision: opt(
		described(
			int({ min: 1 }),
			"Optional: the revision the list's last answer named. If the list changed since, the call is refused.",
		),
	),
});

/** The steps as the kind takes them: trimmed; invalid lists are refused with a reason the model can act on. */
function validatedSteps(steps: TodoSteps): TodoSteps {
	const clean = steps.map((step) => {
		const text = step.text.trim();
		if (text === "") throw invalid("args", "todos: a step's text can't be blank");
		const note = step.note?.trim();
		return { text, status: step.status, ...(note === undefined || note === "" ? {} : { note }) };
	});
	const active = clean.filter((step) => step.status === "in_progress").length;
	if (active > 1) {
		throw invalid("args", `todos: at most one step can be in_progress (got ${active})`);
	}
	const missing = clean.filter((step) => step.status === "blocked" && step.note === undefined);
	if (missing.length > 0) {
		throw invalid(
			"args",
			`todos: blocked steps need a note saying what they wait for (${missing.map((step) => `"${step.text}"`).join(", ")})`,
		);
	}
	return clean;
}

/** The rows of a followed list, watched for one look and let go. */
async function readRows<R>(
	list: Watchable<{ readonly rows: readonly R[] }>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<readonly R[]> {
	const watched = await list.watch(ctx);
	try {
		return watched.value.rows;
	} finally {
		await watched.stop();
	}
}

/** The list things living in the session's own workspace, nearest last. */
async function listThings(here: SessionObjects["here"], ctx: Ctx<PiRoamPrincipal>) {
	const list = await ctx.get(ThingsList, {
		workspace: here.info.value.workspace,
		kind: TodoListKind.name,
		from: "here",
	});
	return await readRows(list.list, ctx);
}

/** The session's todo list thing: the first one already living in the session, else one made there now. */
async function listThingId(here: SessionObjects["here"], ctx: Ctx<PiRoamPrincipal>): Promise<TodoListId> {
	const existing = await listThings(here, ctx);
	const first = existing.find((row) => !row.hidden)?.thing as TodoListId | undefined;
	if (first !== undefined) return first;
	const made = await makeAsAgents(here, undefined, TodoListKind, { name: TODO_LIST_THING_NAME, input: {} }, ctx);
	const after = await listThings(here, ctx);
	return (after.find((row) => !row.hidden)?.thing as TodoListId | undefined) ?? made;
}

/** The direct `update_todos` tool for one session's objects. */
function updateTodosTool(objects: SessionObjects) {
	return defineTool({
		name: UPDATE_TODOS_TOOL,
		description: UPDATE_TODOS_DESCRIPTION,
		parameters: UpdateTodos,
		direct: true,
		execute: async ({ steps, expectedRevision }, api, context) => {
			const conversation = conversationKey(api.conversationId);
			const clean = validatedSteps(steps);
			const record = await chord(async (ctx) => {
				// The switch is checked at the call: a place may have turned the tool off since it was offered.
				const held = withTicks(await inEffectAt(objects.here, undefined, TodoToolsKind, ctx), "use");
				if (held === undefined || held.disabled.value.includes(UPDATE_TODOS_TOOL)) {
					throw forbidden(`${UPDATE_TODOS_TOOL} is switched off here`);
				}
				const id = await listThingId(objects.here, ctx);
				const list = await getThingWith(TodoListKind, id, "write", ctx);
				return await list.setTodos(
					{
						conversation,
						steps: clean,
						...(expectedRevision === undefined ? {} : { expectedRevision }),
					},
					ctx,
				);
			}, context);
			const total = record.steps.length;
			const done = record.steps.filter((step) => step.status === "completed").length;
			const blocked = record.steps.filter((step) => step.status === "blocked");
			const active = record.steps.filter((step) => step.status === "in_progress");
			let text: string;
			if (total === 0) text = `Cleared the todo list (revision ${record.revision}).`;
			else {
				text = `Todo list saved (revision ${record.revision}): ${done} of ${total} completed`;
				if (blocked.length > 0) text += `; ${blocked.length} blocked`;
				if (active.length === 1) text += `; in progress: "${active[0]!.text}"`;
				else if (done === total) text += "; all completed";
				text += ".";
			}
			return { output: [{ type: "text" as const, text }] };
		},
	});
}

export default defineFacet((_host, self) => {
	switchesTools(self, TodoToolsKind, {
		description: "Todos: the agent's todo list in a small card in the chat.",
		instructions:
			"The tools here read and switch the todos card's settings; the card itself is written with the direct " +
			"tool `update_todos`.",
		names: TODO_SWITCHES,
		seed: "Todos",
	});
	thingHarness(self, TodoToolsKind, (things, objects) => {
		const nearest = things.at(-1);
		const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
		if (nearest === undefined || use === undefined) return {};
		const again = againWhen([use.disabled], (disabled) => disabled.includes(UPDATE_TODOS_TOOL));
		if (use.disabled.value.includes(UPDATE_TODOS_TOOL)) return { again };
		return {
			prompt: [{ key: "todos", render: () => TODOS_GUIDE }],
			tools: [updateTodosTool(objects)],
			again,
		};
	});
});
