// The Mermaid Studio plugin's names on the page (`/v1/web`'s `plugin`): its side pane token and its route shape. A
// module of its own, so every page file declaring one imports it without a cycle.

import { plugin, type RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { DiagramId } from "./contract.ts";

/** The maker of the plugin's names on the page. */
export const mermaidStudioWeb = plugin("mermaid-studio");

/**
 * The studio's side pane in a session (`mermaid-studio.pane`): its piece is a diagram's id, or none (pick a diagram).
 * Opened from the session area's "+" menu, beside the chat, so the person keeps talking while seeing the diagram.
 */
export const DiagramPane = mermaidStudioWeb.sidePart<DiagramId | undefined>("pane");

/** The pane's piece of the address: one diagram's id, or none (the list of diagrams). */
export const diagramPaneRoute: RouteShape<DiagramId | undefined> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: undefined, inner: [] };
		return segments.length === 1 ? { value: segments[0] as DiagramId, inner: [] } : undefined;
	},
	format: (diagram) => (diagram === undefined ? [] : [diagram]),
};
