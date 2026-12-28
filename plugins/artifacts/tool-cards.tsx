// The page tools' cards in the transcript: a line saying what the agent did, and in its opened step the page by name,
// with Open showing it beside the chat. Which page it was is what the tool kept of the call (its `subject`).

import { Button } from "@earendil-works/elanor-react";
import { DescriptionIcon, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import { type CardCall, type ToolCard, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./artifacts.module.css";
import { type PageId, PageKind } from "./contract.ts";
import { PagePane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { nameOf } from "./page-view.tsx";

/** The `artifacts__page__make` call's card. */
export const MAKE_CARD: ToolCard = {
	describe: (call) => {
		const name = argument(call, "name");
		if (name === undefined) return { kind: "tool", verb: messages.message("cardMade") };
		return { kind: "tool", verb: messages.message("cardMadeNamed", name), object: name };
	},
	running: () => ({ kind: "tool", verb: messages.message("cardMaking") }),
	detail: PageOfCall,
	callDetail: PageOfCall,
};

/** The `artifacts__page__edit` and `artifacts__page__write` calls' card. */
export const WRITE_CARD: ToolCard = {
	describe: () => ({ kind: "tool", verb: messages.message("cardWrote") }),
	running: () => ({ kind: "tool", verb: messages.message("cardWriting") }),
	detail: PageOfCall,
	callDetail: PageOfCall,
};

/** The `artifacts__page__restore` call's card. */
export const RESTORE_CARD: ToolCard = {
	describe: () => ({ kind: "tool", verb: messages.message("cardRestored") }),
	running: () => ({ kind: "tool", verb: messages.message("cardWriting") }),
	detail: PageOfCall,
	callDetail: PageOfCall,
};

/** The page a call made or changed, by its name now, and Open where the chat has a side area. */
function PageOfCall({ call }: { readonly call: CardCall }) {
	const { t } = useMessages(messages);
	const pages = useThings(call.session, { kind: PageKind });
	const side = useSessionSide();
	const page = argument(call, "page") as PageId | undefined;
	if (page === undefined) return null;
	return (
		<div className={styles.cardPage} data-artifacts-card={page}>
			<DescriptionIcon />
			<span className={styles.rowName}>
				{nameOf(pages.kind === "ready" ? pages.rows : [], page) ?? t("paneTitle")}
			</span>
			{side === undefined ? null : (
				<Button density="compact" hierarchy="tertiary" onClick={() => side.open(PagePane, page)}>
					{t("openBeside")}
				</Button>
			)}
		</div>
	);
}

/** Text argument `name` of a call: what its tool kept of it, else what the model gave; none of a cut text. */
function argument(call: CardCall, name: string): string | undefined {
	const value = call.subject?.[name] ?? (call.args.kind === "object" ? call.args.value[name] : undefined);
	return typeof value === "string" ? value : undefined;
}
