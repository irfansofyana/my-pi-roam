// The Artifacts plugin's names on the page (`/v1/web`'s `plugin`): its side pane token and its route shape. A module
// of its own, so every page file declaring one imports it without a cycle.

import { plugin, type RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { PageId } from "./contract.ts";

/** The maker of the plugin's names on the page. */
export const artifactsWeb = plugin("artifacts");

/**
 * The page's side pane in a session (`artifacts.pane`): its piece is a page's id, or none (pick a page). Opened from
 * the session area's "+" menu, beside the chat, so the person keeps talking while seeing the page.
 */
export const PagePane = artifactsWeb.sidePart<PageId | undefined>("pane");

/** The pane's piece of the address: one page's id, or none (the list of pages). */
export const pagePaneRoute: RouteShape<PageId | undefined> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: undefined, inner: [] };
		return segments.length === 1 ? { value: segments[0] as PageId, inner: [] } : undefined;
	},
	format: (page) => (page === undefined ? [] : [page]),
};
