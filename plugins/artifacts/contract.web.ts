// The Artifacts plugin's names on the page (`/v1/web`'s `plugin`): its side pane token, its route shape and its page slots. A module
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

/** An HTML page's source being edited: its words now, as they were taken, and the version they were taken from. */
export type Draft = { readonly source: string; readonly was: string; readonly from: number };

/** An HTML page's source being edited, by the page's id, until it is saved or discarded: leaving the page keeps it. */
export const Drafts = artifactsWeb.pageSlot<Draft | null>("drafts", { initial: null });

/** The page New just made, until it shows: it opens to be named and typed in. */
export const JustMade = artifactsWeb.pageSlot<PageId | null>("made", { initial: null });

/** The pane's piece of the address: one page's id, or none (the list of pages). */
export const pagePaneRoute: RouteShape<PageId | undefined> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: undefined, inner: [] };
		return segments.length === 1 ? { value: segments[0] as PageId, inner: [] } : undefined;
	},
	format: (page) => (page === undefined ? [] : [page]),
};
