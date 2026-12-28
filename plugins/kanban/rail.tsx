// The coding rail's Kanban entry: an app link in the top actions; the board list stays in the Kanban app.

import { ButtonLink } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useLinks, useMessages, ViewColumn2Icon } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import { KanbanApp } from "./contract.ts";
import { messages } from "./messages.ts";
import { kanbanPlugin } from "./plugin.ts";

/** Opens the Kanban app from the coding rail's top actions. */
function KanbanRailOpen({ root }: { readonly root: WorkspaceId; readonly model?: unknown }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const href = links.href({ kind: "workspace", workspace: root }, { kind: "app", app: KanbanApp });
	return (
		<ButtonLink data-kanban-rail-open="" hierarchy="tertiary" href={href} iconStart={<ViewColumn2Icon />}>
			{t("todo")}
		</ButtonLink>
	);
}

/** The coding rail's Kanban entry, below New, Automations and Artifacts. */
export const KANBAN_RAIL: readonly CodingRailSection[] = [
	{
		slot: "header",
		part: kanbanPlugin.id("rail-open"),
		order: 3,
		component: KanbanRailOpen,
	},
];
