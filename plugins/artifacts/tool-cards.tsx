// The page tools' cards in the transcript: one line each, saying what the agent did to which page.

import type { ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";

/** The `artifacts__page__write` call's card. */
export const WRITE_CARD: ToolCard = {
	describe: () => ({ kind: "tool", verb: messages.message("cardWrote") }),
	running: () => ({ kind: "tool", verb: messages.message("cardWriting") }),
};

/** The `artifacts__page__make` call's card. */
export const MAKE_CARD: ToolCard = {
	describe: () => ({ kind: "tool", verb: messages.message("cardMade") }),
	running: () => ({ kind: "tool", verb: messages.message("cardMaking") }),
};
