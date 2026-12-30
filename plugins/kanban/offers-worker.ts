// The worker's side of taking back a review nobody waits on (`offers.ts`): what the server asks of this session, and
// what this session finds on its own as it starts.

import {
	allow,
	type Ctx,
	constant,
	contribute,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	type RequestId,
	type SessionId,
	SessionRequests,
	SessionRequestWrites,
} from "@earendil-works/pi-roam/v1";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { Review } from "./contract.ts";
import { OfferKeeper, Offers } from "./offers.ts";
import { kanbanPlugin } from "./plugin.ts";

/** Takes back `session`'s open reviews, all but those in `keep`. */
export async function withdrawOffers(
	session: SessionId,
	keep: readonly string[],
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const { rows } = await (await ctx.get(SessionRequests, { session })).page({ closed: false, limit: 100 }, ctx);
	const writes = await ctx.get(SessionRequestWrites, { session });
	for (const { request, type } of rows) {
		if (type === Review.name && !keep.includes(request)) await writes.withdraw({ request }, ctx);
	}
}

/** Serves `OfferKeeper`, and clears once, as the worker starts, the reviews left open. */
export function serveOfferKeeper(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		OfferKeeper,
		({ session }, _principal, _admitted, self) => {
			const runtime = self.registry(WorkerRuntime);
			return {
				// As this worker and not as the server that asks: only the session that raised it may take it back.
				takeBack: ({ request }, ctx) =>
					runtime.value.host.root(async (root) => {
						await (await root.get(SessionRequestWrites, { session })).withdraw(
							{ request: request as RequestId },
							root,
						);
						return null;
					}, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("kanban: the server only takes reviews back")),
		},
	);
	contribute(host, kanbanPlugin.id("offers-left"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		self.onLive(async (ctx) => {
			const { session, host: worker } = runtime.value;
			try {
				await worker.root(async (root) => {
					const keep = await (await root.get(Offers, { session })).waiting({}, root);
					if (keep !== null) await withdrawOffers(session, keep, root);
				}, ctx);
			} catch {
				// The server is away: the next start looks again.
			}
		});
	});
}
