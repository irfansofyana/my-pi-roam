// The server's side of taking back a review nobody waits on (`offers.ts`).

import {
	allow,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	type RequestId,
	type SessionId,
	sleep,
	until,
} from "@earendil-works/pi-roam/v1";
import { RequestOutcomeOf } from "@earendil-works/pi-roam/v1/server";
import { OfferKeeper, Offers } from "./offers.ts";
import { stageOf } from "./rules.ts";
import { KanbanStore } from "./store.ts";

/** Serves `Offers`, to the session's own worker alone. */
export function serveOffers(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Offers,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(KanbanStore, {});
			return {
				waiting: async (_args, ctx) => {
					const boards = new Map((await store.allBoards({}, ctx)).map((row) => [row.board, row.statuses]));
					const own = (await store.allCards({}, ctx)).filter(({ body }) => body.session === session);
					const at = (stage: string) =>
						own.filter(
							({ board, body }) => !body.archived && stageOf(boards.get(board) ?? [], body.status) === stage,
						);
					if (at("working").length > 0) return null;
					const offered = new Set(at("review").map(({ board, card }) => `${board}/${card}`));
					return (await store.reviews({}, ctx))
						.filter(({ board, card }) => offered.has(`${board}/${card}`))
						.map(({ request }) => request);
				},
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("kanban: the session's own worker only"),
				),
		},
	);
}

/** How long a session's worker has to take a review back: one whose machine is away is tried again later. */
const TAKE_MS = 20_000;
/** How long after a try that failed the next one waits. */
const AGAIN_MS = 5 * 60_000;
const tried = new Map<string, number>();

/** Whether `request` asks nobody any more: settled before, or taken back now by `session`, which asked it. */
export async function takenBack(
	session: SessionId | null,
	request: RequestId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<boolean> {
	if (Date.now() - (tried.get(request) ?? 0) < AGAIN_MS) return false;
	const settled = async (): Promise<boolean> => {
		const ref = await ctx.get(RequestOutcomeOf, { request });
		try {
			return (await until(ref.outcome, () => true, ctx)).kind !== "open";
		} finally {
			ref.release();
		}
	};
	if (await settled()) return true;
	// Nobody is left to take it back: archiving or removing the session that asked closes it.
	if (session === null) return true;
	try {
		const late = sleep(TAKE_MS, ctx).then(() => {
			throw new Error("kanban: the session's worker did not answer");
		});
		const keeper = await Promise.race([ctx.get(OfferKeeper, { session }), late]);
		try {
			await Promise.race([keeper.takeBack({ request }, ctx), late]);
		} finally {
			keeper.release();
		}
	} catch {
		// Its machine is away, or it closed meanwhile; what the request says now decides.
	}
	const done = await settled();
	if (done) tried.delete(request);
	else tried.set(request, Date.now());
	return done;
}
