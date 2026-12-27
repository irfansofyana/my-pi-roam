// The coding rail's Artifacts entry: a section listing the pages the person can reach, the newest save first, with its
// search and place filter, drawn from whatever place the rail sits in.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import { LibraryRows } from "./library.tsx";
import { messages } from "./messages.ts";
import { artifactsPlugin } from "./plugin.ts";

/** The rail's Artifacts section, drawn from whatever place the rail sits in. */
function ArtifactsRail({ root }: { readonly root: WorkspaceId }) {
	return <LibraryRows under={root} compact />;
}

/** The coding rail's Artifacts section, before Places and after Pinned. */
export const ARTIFACTS_RAIL: readonly CodingRailSection[] = [
	{
		slot: "body",
		part: artifactsPlugin.id("library"),
		order: 45,
		title: messages.message("libraryTitle"),
		component: ArtifactsRail,
	},
];
