// The coding rail's Artifacts entry: a section listing the pages the person can reach, the newest save first, with its
// search and place filter, drawn from whatever place the rail sits in.

import { ButtonLink } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DescriptionIcon, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import { ArtifactsApp } from "./contract.ts";
import { messages } from "./messages.ts";
import { artifactsPlugin } from "./plugin.ts";

/** Opens the Artifacts library app from the coding rail's top actions. */
function ArtifactsRailOpen({ root }: { readonly root: WorkspaceId; readonly model?: unknown }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const href = links.href({ kind: "workspace", workspace: root }, { kind: "app", app: ArtifactsApp });
	return (
		<ButtonLink data-artifacts-rail-open="" hierarchy="tertiary" href={href} iconStart={<DescriptionIcon />}>
			{t("libraryTitle")}
		</ButtonLink>
	);
}

/** The coding rail's Artifacts entry, below New and Automations. */
export const ARTIFACTS_RAIL: readonly CodingRailSection[] = [
	{
		slot: "header",
		part: artifactsPlugin.id("rail-open"),
		order: 2,
		component: ArtifactsRailOpen,
	},
];
