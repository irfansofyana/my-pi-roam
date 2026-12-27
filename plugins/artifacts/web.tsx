// The Artifacts plugin's web facet: the page's side pane beside a session's chat, opened from the session area's "+"
// menu, and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { DescriptionIcon } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { PagePane, pagePaneRoute } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { SidePaneView } from "./side-pane.tsx";
import { MAKE_CARD, WRITE_CARD } from "./tool-cards.tsx";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: PagePane,
			title: messages.message("paneTitle"),
			icon: DescriptionIcon,
			component: SidePaneView,
			route: pagePaneRoute,
			// The pane and its frame stay while another view of the area shows.
			keepMounted: true,
		}),
	]);
	toolCard(self, "artifacts__page__make", MAKE_CARD);
	toolCard(self, "artifacts__page__write", WRITE_CARD);
	self.contribute(Translations, messages.translations);
});
