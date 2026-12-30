// The Excalidraw plugin's web facet: the drawing being written above the message box (a composer `below` part that goes
// to the conversation's dock), a drawing's card in the chat, the other tools' words, and the switch under Agent tools.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, DrawIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { composerPart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { DRAW_TOOL, EDITS_TOOL, EXCALIDRAW_SWITCHES, ExcalidrawToolsKind, GUIDE_TOOL } from "./contract.ts";
import { DRAW_CARD, EDITS_CARD, GUIDE_CARD } from "./drawing-card.tsx";
import { LiveDrawingSlot } from "./live-drawing.tsx";
import { messages } from "./messages.ts";
import { excalidrawPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	composerPart(self, { slot: "below", part: excalidrawPlugin.id("live"), component: LiveDrawingSlot });
	toolCard(self, DRAW_TOOL, DRAW_CARD);
	toolCard(self, GUIDE_TOOL, GUIDE_CARD);
	toolCard(self, EDITS_TOOL, EDITS_CARD);
	switchesPage(self, ExcalidrawToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: DrawIcon,
		switches: EXCALIDRAW_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			[DRAW_TOOL]: { label: messages.message("toolDraw"), line: messages.message("toolDrawLine") },
		},
	});
	self.contribute(Translations, messages.translations);
});
