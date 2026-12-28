// The threads plugin's web facet: it replaces the coding app's rail with the Threads/Projects rail and adds the
// filing actions to every session row's menu, with its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions, CodingRailRows, RailView } from "@earendil-works/pi-roam/v1/web/coding";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { ACTIONS } from "./actions.ts";
import { ThreadsSessionContext } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { PROJECT_RAIL_ROWS } from "./project-activity.tsx";
import { ThreadsRail } from "./rail.tsx";
import { ThreadsSessionMark } from "./session-mark.tsx";

export default defineFacet((host, self) => {
	host.serve(ThreadsSessionContext, {
		compose: (table) => table.flatMap((entry) => entry.value).sort((a, b) => a.order - b.order),
	});
	self.contribute(Components, [
		componentOf(RailView, ThreadsRail, { replaces: true }),
		componentOf(SessionMark, ThreadsSessionMark, { replaces: true }),
	]);
	self.contribute(CodingRailActions, ACTIONS);
	self.contribute(CodingRailRows, PROJECT_RAIL_ROWS);
	self.contribute(Translations, messages.translations);
});
