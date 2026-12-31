// The Mermaid Studio plugin's web facet: the diagram kind's page (its one view, the studio), its side pane beside a
// session's chat, the `mermaid_render` tool's card in transcripts, and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { DrawIcon, type ThingViewProps, thingPage } from "@earendil-works/pi-roam/v1/web";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { composerPart, SessionParts, sidePart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { AskSlot } from "./ask-agent.tsx";
import { DiagramKind, DiagramView } from "./contract.ts";
import { DiagramPane, diagramPaneRoute } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { mermaidStudioPlugin } from "./plugin.ts";
import { DiagramPaneView } from "./side-pane.tsx";
import { Studio } from "./studio.tsx";
import { RENDER_CARD } from "./tool-cards.tsx";
import { RENDER_TOOL } from "./tools.ts";

/** What the studio view reads in the hold's first answer: nothing; the text opens as a session of its own. */
const STUDIO_READ = [] as const;

/** The diagram kind's view: the studio over its live text. */
function DiagramScreen({ held }: ThingViewProps<typeof DiagramKind, typeof STUDIO_READ>) {
	return <Studio read={held.can.read} write={held.can.write} />;
}

export default defineFacet((_host, self) => {
	thingPage(self, DiagramKind, {
		title: messages.message("kindTitle"),
		icon: DrawIcon,
		views: [
			{
				id: DiagramView,
				title: messages.message("view"),
				area: "main",
				component: DiagramScreen,
				read: STUDIO_READ,
				// Drawing it again drops the editor's state and the drawn diagram: kept while another tab shows.
				keepMounted: true,
			},
		],
	});
	self.contribute(SessionParts, [
		sidePart({
			token: DiagramPane,
			title: messages.message("paneTitle"),
			icon: DrawIcon,
			component: DiagramPaneView,
			route: diagramPaneRoute,
			// The editor and the drawn diagram stay while another view of the area shows.
			keepMounted: true,
		}),
	]);
	// A diagram can be named in a message (`@`), and the pane puts the one it shows there.
	thingMention(self, DiagramKind, { title: messages.message("kindTitle"), icon: DrawIcon });
	composerPart(self, { slot: "footer", part: mermaidStudioPlugin.id("ask"), component: AskSlot });
	toolCard(self, RENDER_TOOL, RENDER_CARD);
	self.contribute(Translations, messages.translations);
});
