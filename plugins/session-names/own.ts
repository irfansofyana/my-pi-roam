// The object a session's worker names its session through. The server holds the one rule that matters: a name is
// replaced only while it still is the one Pi Roam made from the first message.

import { bool, method, obj, Server, SessionId, str } from "@earendil-works/pi-roam/v1";
import { sessionNamesPlugin } from "./plugin.ts";

/** The longest name a session may have here. */
const Name = str({ min: 1, max: 200 });

/** Session `session`'s naming, for its worker only. */
export const SessionNaming = sessionNamesPlugin.remote("naming", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/**
		 * Whether the session is named `name` now. With `wait`, a moment is given for it to become so: Pi Roam names a
		 * new session while its first request is already on its way.
		 */
		named: method(obj({ name: Name, wait: bool() }), bool()),
		/** Renames the session from `from` to `to`; `false`, changing nothing, when it has another name by now. */
		rename: method(obj({ from: Name, to: Name }), bool()),
	},
});
