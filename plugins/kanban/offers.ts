// The two objects that take back a review nobody waits on. A card leaves Review without its request answered when a
// person lands it from the board, moves it or comments on it, or an agent lands it. The request would stay open: its
// session says "Needs you" and the Inbox counts it, for a card that asks nothing. Only the session that asked may take
// a request back, so the server asks that session's worker (`OfferKeeper`); a worker that starts asks the server what
// still waits (`Offers`), which clears what an earlier build left open.

import { arr, method, nul, nullable, obj, Server, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { kanbanPlugin } from "./plugin.ts";

/** Session `session`'s reviews as the boards have them, for its own worker. */
export const Offers = kanbanPlugin.remote("offers", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/** The reviews that still wait for a person; null while a card is at work, whose agent may be offering it now. */
		waiting: method(obj({}), nullable(arr(str()))),
	},
});

/** Session `session`'s own hand on its reviews, for the server. */
export const OfferKeeper = kanbanPlugin.remote("offer-keeper", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** Takes `request` back; one settled meanwhile is left as it is. */
		takeBack: method(obj({ request: str() }), nul()),
	},
});
