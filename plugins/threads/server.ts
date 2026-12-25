// The threads plugin on the server: its four private marks, the Selections the coding rail's sidebar reads, and the
// sessions' pull requests (their store, `SessionPulls`, and cleanup when a session leaves).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveMarks, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { MARKS, SELECTIONS } from "./contract.ts";
import { PullStore, servePulls } from "./pulls-server.ts";

export default defineFacet((host, self) => {
	serveMarks(host, MARKS);
	serveSelections(host, SELECTIONS);
	servePulls(host);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(PullStore, {})).forget({ session }, ctx);
	});
});
