// The Todos plugin on the server: the list kind (`todos.list`) over one value per thing kept by the base
// (`ListsValue`: each conversation's steps, revision and last change time), and the tools kind's switches
// (`TodoToolsKind`, the harness's `serveToolSwitches`). `setTodos` validates the steps (non-blank text, at most one
// `in_progress`, a note on every `blocked` step), refuses a stale `expectedRevision`, writes one conversation's whole
// list in its own transaction, and keeps at most `MAX_LISTS` conversations (the most recently updated).

import { defineFacet, epochNow, invalid } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { TODO_SWITCHES, TodoListKind, TodoListsState, type TodoRecord, TodoToolsKind } from "./contract.ts";
import { todosPlugin } from "./plugin.ts";

/** The most conversations' lists one list thing keeps (least recently updated dropped). */
const MAX_LISTS = 20;

/** One list thing's value: every conversation's list. */
const ListsValue = todosPlugin.thingValue(TodoListKind, "lists", {
	version: 1,
	schema: TodoListsState,
	empty: { lists: [] },
});

/** The tools kind's switches: the tools off. */
const TodoSwitches = todosPlugin.thingValue(TodoToolsKind, "switches", switchesValue(TODO_SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, TodoToolsKind, TODO_SWITCHES, TodoSwitches);
	thingServer(host, TodoListKind, {
		values: [ListsValue],
		implement: ({ thing, self }) => {
			const value = ListsValue.at(self, thing);
			return {
				lists: () => self.derive([value.value], ([{ lists }]) => lists),
				setTodos: async ({ conversation, steps, expectedRevision }, ctx) => {
					const clean = steps.map((step) => {
						const text = step.text.trim();
						if (text === "") throw invalid("args", "todos: a step's text can't be blank");
						const note = step.note?.trim();
						return {
							text,
							status: step.status,
							...(note === undefined || note === "" ? {} : { note }),
						};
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
					let saved: TodoRecord | undefined;
					await value.update((current) => {
						const existing = current.lists.find((list) => list.conversation === conversation);
						const revision = (existing?.revision ?? 0) + 1;
						if (expectedRevision !== undefined && expectedRevision !== (existing?.revision ?? 0)) {
							throw invalid(
								"args",
								`todos: the list changed since revision ${expectedRevision} (now ${existing?.revision ?? 0}); read it and send the whole list again`,
							);
						}
						const record: TodoRecord = { conversation, steps: clean, revision, updatedAt: epochNow() };
						saved = record;
						let lists =
							clean.length === 0
								? current.lists.filter((list) => list.conversation !== conversation)
								: [...current.lists.filter((list) => list.conversation !== conversation), record];
						if (lists.length > MAX_LISTS) {
							lists = [...lists].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_LISTS);
						}
						current.lists = lists;
						return current;
					}, ctx);
					return saved!;
				},
			};
		},
	});
});
