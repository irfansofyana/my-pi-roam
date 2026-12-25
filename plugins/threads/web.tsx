// The threads plugin's web facet: it replaces the coding app's rail with the Threads/Projects rail and adds the
// filing actions to every session row's menu, with its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions, RailView } from "@earendil-works/pi-roam/v1/web/coding";
import { ACTIONS } from "./actions.ts";
import { messages } from "./messages.ts";
import { ThreadsRail } from "./rail.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(RailView, ThreadsRail, { replaces: true })]);
	self.contribute(CodingRailActions, ACTIONS);
	self.contribute(Translations, messages.translations);
});
