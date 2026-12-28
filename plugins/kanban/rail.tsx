// The coding rail's To do entry: every board the person can reach, each row saying what needs them, so the board is a
// click away instead of an address to remember.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import { messages } from "./messages.ts";
import { kanbanPlugin } from "./plugin.ts";
import { BoardsRail } from "./todo.tsx";

/** The rail's To do section, drawn from whatever place the rail sits in. */
function KanbanRail({ root }: { readonly root: WorkspaceId }) {
	return <BoardsRail root={root} />;
}

/** The coding rail's Kanban section, below Artifacts and above Places. */
export const KANBAN_RAIL: readonly CodingRailSection[] = [
	{
		slot: "body",
		part: kanbanPlugin.id("rail"),
		order: 46,
		title: messages.message("todo"),
		component: KanbanRail,
	},
];
