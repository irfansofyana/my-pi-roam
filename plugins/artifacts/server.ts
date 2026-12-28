// The Artifacts plugin on the server: the page kind over its revisions (`ArtifactsStore`). The things layer makes,
// links, admits and deletes pages. A make's first revision is written before the commit that makes the page
// (`making`); its revisions go when the thing goes (`deleted`).

import { type Caller, callerKeyOf, defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { PageKind, PageView, REVISIONS_MAX } from "./contract.ts";
import { ArtifactsStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	thingServer(host, PageKind, {
		implement: ({ thing, caller, self }) => {
			const store = self.get(ArtifactsStore, {});
			const author = authorOf(caller);
			return {
				readSource: (_args, ctx) => store.read({ page: thing }, ctx),
				stats: (_args, ctx) => store.stats({ page: thing }, ctx),
				writeSource: ({ source, expectedVersion }, ctx) =>
					store.write(
						{
							page: thing,
							source,
							author,
							...(expectedVersion === undefined ? {} : { expectedVersion }),
						},
						ctx,
					),
				restore: ({ version }, ctx) => store.restore({ page: thing, version }, ctx),
				revisions: async (_args, ctx) =>
					(await store.revisions.ofPage.page({ page: thing }, REVISIONS_MAX, ctx)).items,
				publish: ({ pin }, ctx) =>
					store.publish({ page: thing, ...(pin === undefined || pin === null ? {} : { pin }) }, ctx),
				unpublish: (_args, ctx) => store.unpublish({ page: thing }, ctx),
				shareState: (_args, ctx) => store.shareState({ page: thing }, ctx),
			};
		},
		/** A new page: its first revision, before the commit that makes the thing, and its own view as its opens-with. */
		making: async ({ thing, input }, ctx) => {
			await (await ctx.get(ArtifactsStore, {})).write(
				{ page: thing, source: input.source ?? "", author: authorOf(ctx.principal) },
				ctx,
			);
			return { view: PageView };
		},
		/** Its revisions go with it. The things layer may run this again; `clear` is safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(ArtifactsStore, {})).clear({ page: thing }, ctx);
		},
	});
});

/** Who a revision is written by: a person's or a session's key, or `unknown` when the call ran with no principal. */
function authorOf(principal: unknown): string {
	// A worker's principal and an agent's read alike to `callerKeyOf`; only the key is kept here.
	return principal === undefined || principal === null ? "unknown" : callerKeyOf(principal as Caller);
}
