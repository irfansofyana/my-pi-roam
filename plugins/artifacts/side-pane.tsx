// The page's side pane in a session: one page beside the chat (`page-body.tsx`), or without a page, the
// pages the reader sees from here, each opening in place, and New page making one in the session's project (else in it).

import { Button, IconButton } from "@earendil-works/elanor-react";
import { compareNames, mayMake, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	AddIcon,
	ArrowBackIcon,
	DescriptionIcon,
	ErrorLine,
	NotAvailable,
	useAction,
	useMakeIn,
	useMessages,
	usePageSlot,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import styles from "./artifacts.module.css";
import { AskAgent } from "./ask-agent.tsx";
import { type PageId, PageKind } from "./contract.ts";
import { JustMade } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { PAGE_READ, PageBody } from "./page-body.tsx";
import { nameOf } from "./page-view.tsx";

/** The pane: one page's frame, else the pages to pick from. */
export function SidePaneView({ session, route }: SidePartProps<PageId | undefined>) {
	const page = route.value;
	if (page === undefined) return <PagePicker session={session} onPick={(id) => route.go(id)} />;
	return <PageBeside key={page} session={session} page={page} onBack={() => route.go(undefined)} />;
}

/**
 * Where New page makes one: the session's project when the reader may make a page there and its things show in the
 * session, else the session; `undefined` while that loads, and where they may make none.
 */
function useNewPlace(session: SessionId): WorkspaceId | undefined {
	const here = useWorkspace(session, ["info", "makes"]);
	const info = here.kind === "ready" ? here.held.data.info : undefined;
	const parent = info?.present === true && info.showsThings ? (info.parent ?? undefined) : undefined;
	const above = useWorkspace(parent, ["info", "makes"]);
	// Each `makes` is looked at whenever it is held: the page warns of a member followed and not used.
	const inSession = here.kind === "ready" && mayMake(here.held.data.makes, PageKind);
	const inAbove = above.kind === "ready" && mayMake(above.held.data.makes, PageKind);
	if (parent !== undefined && above.kind === "loading") return undefined;
	if (inAbove && above.held.data.info.kind === Project.name) return parent;
	return inSession ? session : undefined;
}

/** The pages the reader sees from this session, and New page. */
function PagePicker({ session, onPick }: { readonly session: SessionId; readonly onPick: (page: PageId) => void }) {
	const { t } = useMessages(messages);
	const pages = useThings(session, { kind: PageKind });
	const place = useNewPlace(session);
	const make = useMakeIn();
	const [, setMade] = usePageSlot(JustMade);
	const action = useAction();
	const rows = pages.kind === "ready" ? [...pages.rows].sort(compareNames) : undefined;
	return (
		<div className={styles.pane} data-artifacts-side-picker="">
			<div className={styles.paneHead}>
				<div className={styles.paneTitleRow}>
					<span className={styles.mark}>
						<DescriptionIcon />
					</span>
					<span className={styles.title}>{t("pickTitle")}</span>
					<span className={styles.spacer} />
					{place !== undefined ? (
						<Button
							density="compact"
							iconStart={<AddIcon />}
							pending={action.pending}
							data-artifacts-picker-new=""
							onClick={async () => {
								const done = await action.run((ctx) =>
									make(place, PageKind, { name: t("newPageName"), input: { format: "markdown" } }, ctx),
								);
								if (done.kind !== "done") return;
								setMade(done.value.thing as PageId);
								onPick(done.value.thing as PageId);
							}}
						>
							{t("newPage")}
						</Button>
					) : null}
				</div>
				<div className={styles.paneHint}>{t("pickHint")}</div>
			</div>
			<div className={styles.paneList}>
				{pages.kind === "unavailable" ? <NotAvailable /> : null}
				{pages.kind === "failed" ? <ErrorLine text={pages.error} /> : null}
				{rows === undefined ? null : rows.length === 0 ? (
					<div className={styles.paneEmpty} data-artifacts-empty-list="">
						{t("noPages")}
					</div>
				) : (
					rows.map((row) => (
						<button
							type="button"
							key={row.thing}
							className={styles.row}
							data-artifacts-row=""
							onClick={() => onPick(row.thing as PageId)}
						>
							<DescriptionIcon />
							<span className={styles.rowName}>{row.name}</span>
						</button>
					))
				)}
				<ErrorLine text={action.error} />
			</div>
		</div>
	);
}

/** One page beside the chat, live: an agent's save reaches it as it is made. */
function PageBeside({
	session,
	page,
	onBack,
}: {
	readonly session: SessionId;
	readonly page: PageId;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(messages);
	const hold = useThing(PageKind, session, page, PAGE_READ);
	const pages = useThings(session, { kind: PageKind });
	const [shown, setShown] = useState<number>();
	const back = (
		<IconButton
			aria-label={t("backToList")}
			density="compact"
			hierarchy="tertiary"
			data-artifacts-back=""
			onClick={onBack}
		>
			<ArrowBackIcon />
		</IconButton>
	);
	const title = nameOf(pages.kind === "ready" ? pages.rows : [], page) ?? t("paneTitle");
	return (
		<div className={styles.page} data-artifacts-side-page={page}>
			{hold.kind === "ready" ? (
				<PageBody
					at={session}
					page={page}
					held={hold.held}
					title={title}
					lead={back}
					ask={<AskAgent name={title} page={page} session={session} />}
					shown={shown}
					onShow={setShown}
				/>
			) : (
				<>
					<header className={styles.bar}>{back}</header>
					{hold.kind === "loading" ? <div className={styles.paneEmpty}>{t("loading")}</div> : null}
					{hold.kind === "unavailable" ? <NotAvailable /> : null}
					{hold.kind === "failed" ? <ErrorLine text={hold.error} /> : null}
				</>
			)}
		</div>
	);
}
