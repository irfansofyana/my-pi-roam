// The Artifacts plugin's web facet: the page's side pane beside a session's chat, opened from the session area's "+"
// menu, the library, the screen a shared page's link opens, and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, DescriptionIcon, type RouteShape, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { composerPart, SessionParts, sidePart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { AskSlot } from "./ask-agent.tsx";
import { ArtifactsApp, PageKind, PageView, SharedApp } from "./contract.ts";
import { PagePane, pagePaneRoute } from "./contract.web.ts";
import { LibraryPage } from "./library.tsx";
import { messages } from "./messages.ts";
import { PAGE_READ } from "./page-body.tsx";
import { PageScreen, PageViewRoute } from "./page-view.tsx";
import { artifactsPlugin } from "./plugin.ts";
import { ARTIFACTS_RAIL } from "./rail.tsx";
import { SharedPageRoute } from "./shared-route.ts";
import { SharedPage } from "./shared-view.tsx";
import { SidePaneView } from "./side-pane.tsx";
import { MAKE_CARD, RESTORE_CARD, WRITE_CARD } from "./tool-cards.tsx";

/** The library's piece of the address: none; it shows the same list wherever it is opened. */
const LIBRARY_ROUTE: RouteShape<undefined> = {
	parse: (segments) => (segments.length === 0 ? { value: undefined, inner: [] } : undefined),
	format: () => [],
};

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
				// Its frame's scripts and an edit's place live only in the page: another tab shown keeps them.
				keepMounted: true,
			},
		],
	});
	// The library: every page across projects and Global, on a page of its own and in the coding rail.
	appView(self, {
		id: ArtifactsApp,
		title: messages.message("libraryTitle"),
		icon: DescriptionIcon,
		component: LibraryPage,
		route: LIBRARY_ROUTE,
	});
	// What a shared page's link opens: the page alone, on the whole screen.
	appView(self, {
		id: SharedApp,
		title: messages.message("sharedTitle"),
		icon: DescriptionIcon,
		component: SharedPage,
		route: SharedPageRoute,
		listed: false,
		chrome: "app",
	});
	self.contribute(CodingRailSections, ARTIFACTS_RAIL);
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
	// A page can be named in a message (`@`), and the pane puts the one it shows there.
	thingMention(self, PageKind, { title: messages.message("kindTitle"), icon: DescriptionIcon });
	composerPart(self, { slot: "footer", part: artifactsPlugin.id("ask"), component: AskSlot });
	toolCard(self, "artifacts__page__make", MAKE_CARD);
	toolCard(self, "artifacts__page__edit", WRITE_CARD);
	toolCard(self, "artifacts__page__write", WRITE_CARD);
	toolCard(self, "artifacts__page__restore", RESTORE_CARD);
	self.contribute(Translations, messages.translations);
});
