// The coding rail's Automations entry: an App link on the left side. Making a new automation lives in the app's
// New automation button.

import { ButtonLink } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CalendarMonthIcon, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import { AutomationsApp } from "./contract.ts";
import { messages } from "./messages.ts";
import { automationsPlugin } from "./plugin.ts";

/** Opens the Automations app in the rail's place. */
function AutomationsRailOpen({ root }: { readonly root: WorkspaceId; readonly model?: unknown }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const href = links.href({ kind: "workspace", workspace: root }, { kind: "app", app: AutomationsApp });
	return (
		<ButtonLink data-automations-rail-open="" hierarchy="tertiary" href={href} iconStart={<CalendarMonthIcon />}>
			{t("app")}
		</ButtonLink>
	);
}

/** The coding rail's Automations header entry. */
export const AUTOMATIONS_RAIL: readonly CodingRailSection[] = [
	{
		slot: "header",
		part: automationsPlugin.id("rail-open"),
		order: 1,
		component: AutomationsRailOpen,
	},
];
