// The Artifacts plugin's web facet: the page's side pane beside a session's chat, opened from the session area's "+"
// menu, and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { DescriptionIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { PageKind, PageView } from "./contract.ts";
import { PagePane, pagePaneRoute } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { PAGE_READ, PageScreen, PageViewRoute } from "./page-view.tsx";
import { SidePaneView } from "./side-pane.tsx";
import { MAKE_CARD, WRITE_CARD } from "./tool-cards.tsx";

export default defineFacet((_host, self) => {
	// A page has a page of its own: full screen on a phone, and what "Open in a tab" reaches.
	thingPage(self, PageKind, {
		title: messages.message("kindTitle"),
		icon: DescriptionIcon,
		views: [
			{
				id: PageView,
				title: messages.message("view"),
				area: "main",
				component: PageScreen,
				read: PAGE_READ,
				route: PageViewRoute,
			},
		],
	});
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
