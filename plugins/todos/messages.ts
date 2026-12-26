// The Todos plugin's texts people read: the small checklist card in the chat (adapted from the pi-setup Todos
// extension's session plan panel).

import { todosPlugin } from "./plugin.ts";

/** The Todos plugin's texts, by key. */
export const messages = todosPlugin.messages({
	en: {
		tickRead: "Read the todo list",
		tickWrite: "Update the todo list",
		toolsTitle: "Todos",
		toolsNote:
			"Agents can keep a short todo list you see in a small card in the chat, with a loading circle on the step in progress and a check on each step done.",
		toolsHidden: "Disabled here: agents here and below get no todo list.",
		toolUpdateTodos: "Update todos",
		toolUpdateTodosLine:
			"Write the todo list shown in the chat: steps with pending, in progress, blocked or completed.",
		clearTodos: "Clear todos",
		cardLabel: "Todo list of what Pi is doing",
		heading: (completed: number, total: number) => `Todos · ${completed}/${total} completed`,
		blockedCount: (count: number) => `${count} blocked`,
		agentIdle: "agent idle",
		fromEarlier: "from earlier",
		progress: (note: string) => `Progress: ${note}`,
		working: "Working…",
		show: "Show todos",
		hide: "Hide todos",
		// The tool's card in the transcript
		cardCleared: "Cleared the todos",
		cardUpdating: "Updating the todos…",
		cardUpdated: (done: number, total: number) =>
			done === total ? `Completed the todos (${done}/${total})` : `Updated the todos (${done}/${total} completed)`,
		cardUpdatedGeneric: "Updated the todos",
		cardDescription: (done: number, total: number) => `${done} of ${total} completed`,
		cardSummaryFirst: (count: number) => (count === 1 ? "Updated the todos" : `Updated the todos ${count} times`),
		cardSummaryLater: (count: number) => (count === 1 ? "updated the todos" : `updated the todos ${count} times`),
		// A step's status, for assistive technology (the icon's name)
		stepPending: "To do",
		stepInProgress: "In progress",
		stepBlocked: "Blocked",
		stepCompleted: "Done",
	},
});
