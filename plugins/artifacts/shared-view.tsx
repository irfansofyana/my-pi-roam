// A shared page's own screen, what its link opens (`SharedApp`): the page alone, with nothing of Pi Roam around it and
// nothing to change it with. The link names a slug; the server says which page that is, to an owner alone, for as long
// as it is shared (`SharedLink`), so a page no longer shared goes from an open tab too.

import { ThingPlace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	ErrorLine,
	useCollabText,
	useErrorText,
	useHeld,
	useLinkHref,
	useMessages,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { useChrome } from "@earendil-works/pi-roam/v1/web/chrome";
import styles from "./artifacts.module.css";
import { type PageId, PageKind, PageText, SharedLink } from "./contract.ts";
import { MarkdownPage } from "./markdown-page.tsx";
import { messages } from "./messages.ts";
import { type HeldPage, OldText, PAGE_READ } from "./page-body.tsx";
import { PageFrame } from "./page-frame.tsx";
import { nameOf } from "./page-view.tsx";

const SHARED = ["shared"] as const;
const PLACE = ["workspace"] as const;

/** The page the address's slug names, or that it is not shared. */
export function SharedPage({ route }: AppProps<string | undefined>) {
	useChrome(false);
	const { t } = useMessages(messages);
	const slug = route.value;
	const hold = useHeld(SharedLink, slug === undefined ? undefined : { slug }, SHARED);
	return (
		<main className={styles.page} data-artifacts-shared={slug ?? ""}>
			{slug === undefined ? (
				<Instead words={t("notShared")} />
			) : hold.kind === "ready" ? (
				hold.held.data.shared === null ? (
					<Instead words={t("notShared")} />
				) : (
					<Placed page={hold.held.data.shared.page} pin={hold.held.data.shared.pin} />
				)
			) : hold.kind === "unavailable" ? (
				<Instead words={t("ownersOnly")} />
			) : hold.kind === "failed" ? (
				<ErrorLine text={hold.error} />
			) : (
				<div className={styles.paneEmpty}>{t("loading")}</div>
			)}
		</main>
	);
}

/** The page where it lives now: it may have moved since its link was made. */
function Placed({ page, pin }: { readonly page: PageId; readonly pin: string }) {
	const { t } = useMessages(messages);
	const place = useHeld(ThingPlace, { thing: page }, PLACE);
	if (place.kind === "failed") return <ErrorLine text={place.error} />;
	if (place.kind === "loading") return <div className={styles.paneEmpty}>{t("loading")}</div>;
	// A denial carries no place (`""`).
	const workspace = place.kind === "ready" ? place.held.data.workspace : "";
	if (workspace === "") return <Instead words={t("mayNotRead")} />;
	return <Shown workspace={workspace} page={page} pin={pin} />;
}

/** The page as its link shows it: its newest version, live, or the one it is pinned to. */
function Shown({
	workspace,
	page,
	pin,
}: {
	readonly workspace: WorkspaceId;
	readonly page: PageId;
	readonly pin: string;
}) {
	const { t } = useMessages(messages);
	const hold = useThing(PageKind, workspace, page, PAGE_READ);
	const pages = useThings(workspace, { kind: PageKind });
	if (hold.kind === "loading") return <div className={styles.paneEmpty}>{t("loading")}</div>;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "unavailable") return <Instead words={t("mayNotRead")} />;
	const { read } = hold.held.can;
	if (read === undefined) return <Instead words={t("mayNotRead")} />;
	const { format, version: newest } = hold.held.data.now;
	const version = pin === "latest" ? newest : Number(pin);
	const title = nameOf(pages.kind === "ready" ? pages.rows : [], page) ?? t("paneTitle");
	return (
		<div className={styles.body}>
			{format === "html" ? (
				<PageFrame read={read} version={version} title={title} />
			) : pin === "latest" ? (
				<LiveText held={hold.held} />
			) : (
				<OldText key={version} read={read} version={version} />
			)}
		</div>
	);
}

/** A Markdown page's text as it is typed, to read alone. */
function LiveText({ held }: { readonly held: HeldPage }) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const text = useCollabText(PageText, held.can.read, undefined);
	if (text.kind === "failed") return <ErrorLine text={errorText(text.error)} />;
	if (text.kind !== "open") return <div className={styles.paneEmpty}>{t("loading")}</div>;
	return <MarkdownPage text={text} editing={undefined} onEdit={undefined} onTick={undefined} onPlain={() => {}} />;
}

/** What shows where no page does: why, and the way to the Pi itself. */
function Instead({ words }: { readonly words: string }) {
	const { t } = useMessages(messages);
	const linkHref = useLinkHref();
	return (
		<div className={styles.instead} data-artifacts-not-shared="">
			<p>{words}</p>
			<a className={styles.askOpen} href={linkHref("/")}>
				{t("openPi")}
			</a>
		</div>
	);
}
