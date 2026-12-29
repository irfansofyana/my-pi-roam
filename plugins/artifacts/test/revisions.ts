// More versions of a page, saved by the person at the page as the page itself saves them.

import { BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { type PageId, PageKind } from "../contract.ts";

/** Saves each of `sources` as the next version of `thing`, which lives in `workspace`; `shared` publishes it after. */
export async function saved(
	page: ComponentPage,
	at: { readonly workspace: WorkspaceId; readonly thing: ThingId },
	sources: readonly string[],
	shared = false,
): Promise<void> {
	await page.host.root(async (root) => {
		const held = await root.get(PageKind.contract, { workspace: at.workspace, thing: at.thing as PageId });
		try {
			for (const source of sources) await held.writeSource!({ source }, root);
			if (shared) await held.publish!({}, root);
		} finally {
			held.release();
		}
	}, context);
}
