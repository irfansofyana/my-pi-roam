// The page: the stylesheet of the look, its font as early as possible, and the parts that the look draws itself.
//
// Pi Roam links the stylesheet of each plugin in the head of the page, also on the sign-in page. So the look is there
// before the first paint, and an Apply changes it in an open page.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingScreenTitle } from "@earendil-works/pi-roam/v1/web/coding";
import { ComposerFooterView, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { wrapBuiltIns } from "./built-in.ts";
import { Row, Where } from "./footer.tsx";
import { ScreenTitle, sessionTab } from "./head.tsx";
import "./look.css";
import { messageBox } from "./message-box.tsx";
import { messages } from "./messages.ts";
import { oneRow } from "./one-row.tsx";
import { lookPlugin } from "./plugin.ts";
import { railFoot } from "./rail-foot.tsx";
import { requestCard } from "./request-card.tsx";
import { FollowInbox } from "./waiting.tsx";

export default defineFacet((host, self) => {
	// The browser would load the font only with the first text. Pi Roam draws that later than this line runs.
	// A font that does not load is no error: the text then has the system font.
	document.fonts.load('1em "Inter Look"').catch(() => {});
	self.contribute(Translations, messages.translations);
	oneRow(host);
	wrapBuiltIns(host, [messageBox, sessionTab, railFoot, requestCard]);
	self.contribute(Components, [
		componentOf(ComposerFooterView, Row, { replaces: true }),
		componentOf(CodingScreenTitle, ScreenTitle, { replaces: true }),
	]);
	composerPart(self, { slot: "footer", part: lookPlugin.id("where"), component: Where });
	pageHold(self, FollowInbox);
});
