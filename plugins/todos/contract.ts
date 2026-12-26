// The Todos plugin's kind (`todos.list`) and shared shapes: one list thing per session holding each conversation's
// current todo steps, written by the `update_todos` tool and read live by the card. Data only: every facet imports it.

import {
	arr,
	EpochMs,
	editor,
	type IdOf,
	int,
	method,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { todosPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** The direct tool the agents call with their todo list (whole list every time). */
export const UPDATE_TODOS_TOOL = "update_todos";

/** The todo tool's switches, in the order Settings shows them (one tool). */
export const TODO_SWITCHES = [UPDATE_TODOS_TOOL] as const;

/** The agent tools kind: the `update_todos` tool switched on or off per place; seeded in Pi. */
export const TodoToolsKind = todosPlugin.thing("tools", toolSwitches(TODO_SWITCHES, "Todos"));

/** A todos tools thing's id. */
export type TodoToolsId = IdOf<typeof TodoToolsKind>;

/** A todos tools thing's id's schema (see `TodoToolsId`). */
export const TodoToolsId = str<TodoToolsId>();

/** The name the session's todo list thing is made with. */
export const TODO_LIST_THING_NAME = "Todos";

/** The most steps one list may hold. */
export const TODOS_MAX = 50;

/** The longest title of one step. */
export const TODO_TEXT_MAX = 200;

/** The longest note of one step. */
export const TODO_NOTE_MAX = 500;

/** Every status a step can have. */
export const TODO_STATUSES = ["pending", "in_progress", "blocked", "completed"] as const;

/** A step's status (one of `TODO_STATUSES`). */
export const TodoStatus = oneOf(...TODO_STATUSES);

/** A step's status (see `TodoStatus`). */
export type TodoStatus = Static<typeof TodoStatus>;

/** One step: its short title, status and optional note (a blocked step needs one; an in-progress step's is its progress). */
export const TodoStep = obj({
	text: str({ min: 1, max: TODO_TEXT_MAX }),
	status: TodoStatus,
	note: opt(str({ max: TODO_NOTE_MAX })),
});

/** One step (see `TodoStep`). */
export type TodoStep = Static<typeof TodoStep>;

/** The steps of one list, in order; empty clears the list. */
export const TodoSteps = arr(TodoStep, { max: TODOS_MAX });

/** The steps of one list (see `TodoSteps`). */
export type TodoSteps = Static<typeof TodoSteps>;

/** What the kind's `setTodos` takes: one conversation's whole list. */
export const TodoUpdate = obj({
	conversation: ConversationKey,
	steps: TodoSteps,
	/** The revision the caller last saw (optional): a mismatch is refused instead of overwriting. */
	expectedRevision: opt(int({ min: 1 })),
});

/** What `setTodos` takes (see `TodoUpdate`). */
export type TodoUpdate = Static<typeof TodoUpdate>;

/** One conversation's list as kept: its steps, revision and last change time. */
export const TodoRecord = obj({
	conversation: ConversationKey,
	steps: arr(TodoStep),
	revision: int({ min: 1 }),
	updatedAt: EpochMs,
});

/** One conversation's list (see `TodoRecord`). */
export type TodoRecord = Static<typeof TodoRecord>;

/** The list thing's whole state: each conversation's list. */
export const TodoListsState = obj({ lists: arr(TodoRecord) });

/** The list thing's state (see `TodoListsState`). */
export type TodoListsState = Static<typeof TodoListsState>;

/**
 * A session's todo lists (`todos.list`): one per conversation, written by `update_todos`. One thing per session, in
 * the session's workspace; Read follows the lists, Write sets one (`setTodos`). Made by the session's agents (Editor
 * there).
 */
export const TodoListKind = todosPlugin.thing("list", {
	version: 1,
	make: { atLeast: editor },
	state: { lists: arr(TodoRecord) },
	methods: {
		/** Sets one conversation's whole list to `steps` (empty clears it), bumping its revision. Answers the record. */
		setTodos: method(TodoUpdate, TodoRecord),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["lists"], atLeast: viewer },
		write: { label: messages.message("tickWrite"), gives: ["read", "setTodos"], atLeast: participant },
	},
	input: obj({}),
});

/** A todo list thing's id: a thing of `TodoListKind`. */
export type TodoListId = IdOf<typeof TodoListKind>;

/** A todo list thing's id's schema (see `TodoListId`). */
export const TodoListId = str<TodoListId>();
