// A page's own page: the page whole, what a phone opens and what a link reaches. The pane beside a chat is the same
// page in a narrower place.

import { type RouteShape, type ThingViewProps, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import styles from "./artifacts.module.css";
import { PageKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { type PAGE_READ, PageBody } from "./page-body.tsx";

/** The page view's piece of the address: the older version shown, or none for the newest. */
export type PageShownVersion = { readonly version: number | null };

/** Parses `v/<number>` in a page's address; no segments means the newest version. */
export const PageViewRoute: RouteShape<PageShownVersion> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: { version: null }, inner: [] };
		if (segments.length === 2 && segments[0] === "v") {
			const version = Number(segments[1]);
			if (Number.isInteger(version) && version > 0) return { value: { version }, inner: [] };
		}
		return undefined;
	},
	format: (shown) => (shown.version === null ? [] : ["v", String(shown.version)]),
};

type PageScreenProps = ThingViewProps<typeof PageKind, typeof PAGE_READ, PageShownVersion>;

/** One page, drawn whole. */
export function PageScreen({ workspace, thing, held, route }: PageScreenProps) {
	const { t } = useMessages(messages);
	const pages = useThings(workspace, { kind: PageKind });
	const title = nameOf(pages.kind === "ready" ? pages.rows : [], thing) ?? t("paneTitle");
	return (
		<div className={styles.page} data-artifacts-page={thing}>
			<PageBody
				key={thing}
				at={workspace}
				page={thing}
				held={held}
				title={title}
				shown={route.value.version ?? undefined}
				onShow={(version) => route.go({ version: version ?? null })}
			/>
		</div>
	);
}

/** The name a listed row gives `page`, when it is a name. */
export function nameOf(
	rows: readonly { readonly thing: string; readonly name: string }[],
	page: string,
): string | undefined {
	const name = rows.find((row) => row.thing === page)?.name;
	return name === undefined || name.trim() === "" ? undefined : name;
}
