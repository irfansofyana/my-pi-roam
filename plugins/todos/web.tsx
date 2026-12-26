// The Todos plugin's web facet: the checklist card in a session's chat (a composer `below` part that portals itself
// into the conversation's column above the composer), the `update_todos` tool's card in the transcript, and the tools
// kind's page under Agent tools (`switchesPage`: its one switch in Settings). Its texts, translated.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, TaskAltIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { composerPart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { TODO_SWITCHES, TodoToolsKind, UPDATE_TODOS_TOOL } from "./contract.ts";
import { messages } from "./messages.ts";
import { todosPlugin } from "./plugin.ts";
import { TodosSlot } from "./todos-card.tsx";
import { UPDATE_TODOS_CARD } from "./tool-card.ts";

export default defineFacet((_host, self) => {
	composerPart(self, {
		slot: "below",
		part: todosPlugin.id("card"),
		component: TodosSlot,
	});
	toolCard(self, UPDATE_TODOS_TOOL, UPDATE_TODOS_CARD);
	switchesPage(self, TodoToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: TaskAltIcon,
		switches: TODO_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			update_todos: {
				label: messages.message("toolUpdateTodos"),
				line: messages.message("toolUpdateTodosLine"),
			},
		},
	});
	self.contribute(Translations, messages.translations);
});
