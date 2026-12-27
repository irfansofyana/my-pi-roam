// A page's own page: its source in a sandboxed frame, full screen, with its version picker, its last save, Download
// and Refresh. The pane beside a chat is the same page in a narrower place; this one is what a phone opens, and what
// "Open in a tab" reaches.

import { Button, Heading } from "@earendil-works/elanor-react";
import {
	type RouteShape,
	type ThingViewProps,
	useAction,
	useMessages,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import styles from "./artifacts.module.css";
import { PageKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { downloadSource, PageFrame } from "./page-frame.tsx";

/** The page view reads no state member: its source and stats are asked for through the kind's methods. */
export const PAGE_READ = [] as const;

/** The page view's piece of the address: the revision shown, or none for the newest. */
export type PageShownVersion = { readonly version: number | null };

/** Parses `v/<number>` in a page's address; no segments means the newest revision. */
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
export function PageScreen({ workspace, thing, held }: PageScreenProps) {
	const { t } = useMessages(messages);
	const pages = useThings(workspace, { kind: PageKind });
	const name = pages.kind === "ready" ? titleIn(pages.rows, thing) : undefined;
	const read = held.can.read;
	const write = held.can.write;
	const action = useAction();
	const [shown, setShown] = useState<{ source: string; version: number } | undefined>(undefined);
	const [versions, setVersions] = useState<readonly number[]>([]);

	const load = async (): Promise<{ source: string; version: number } | undefined> => {
		if (read === undefined) return undefined;
		// Reads overlap: a fetch while another is out is fine, and the newest answer is the one shown.
		const done = await action.overlap((ctx) => read.readSource({}, ctx));
		return done.kind === "done" ? done.value : undefined;
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: the fetch follows the thing, not the reference's identity.
	useEffect(() => {
		setShown(undefined);
		setVersions([]);
		if (read === undefined) return;
		let stopped = false;
		// One call at a time: a second one in the same visit answers "busy".
		void (async () => {
			const source = await load();
			if (stopped) return;
			if (source !== undefined) setShown(source);
			const listed = await action.overlap((ctx) => read.revisions({}, ctx));
			if (!stopped && listed.kind === "done") setVersions(listed.value.map((row) => row.version));
		})();
		return () => {
			stopped = true;
		};
	}, [thing, workspace]);

	const restore = async (version: number): Promise<void> => {
		if (write === undefined || read === undefined) return;
		const done = await action.run((ctx) => write.restore({ version }, ctx));
		if (done.kind !== "done") return;
		const next = await load();
		if (next !== undefined) setShown(next);
		const listed = await action.overlap((ctx) => read.revisions({}, ctx));
		if (listed.kind === "done") setVersions(listed.value.map((row) => row.version));
	};

	const title = name ?? t("paneTitle");
	return (
		<div className={styles.pageScreen} data-artifacts-page={thing}>
			<header className={styles.pageScreenHead}>
				<Heading className={styles.pageScreenTitle} level={2} size={3}>
					{title}
				</Heading>
				<span className={styles.spacer} />
				{shown !== undefined && versions.length > 1 ? (
					<select
						className={styles.version}
						aria-label={t("version")}
						data-artifacts-page-versions=""
						value={shown.version}
						onChange={(event) => void restore(Number(event.target.value))}
					>
						{versions.map((version) => (
							<option key={version} value={version}>
								v{version}
							</option>
						))}
					</select>
				) : shown === undefined ? null : (
					<span className={styles.version}>{`v${shown.version}`}</span>
				)}
				<Button
					density="compact"
					hierarchy="tertiary"
					data-artifacts-page-download=""
					disabled={shown === undefined}
					onClick={() => {
						if (shown !== undefined) downloadSource(title, shown.source);
					}}
				>
					{t("download")}
				</Button>
				<Button
					density="compact"
					hierarchy="tertiary"
					pending={action.pending}
					data-artifacts-page-refresh=""
					onClick={() => {
						void load().then((next) => {
							if (next !== undefined) setShown(next);
						});
					}}
				>
					{t("refresh")}
				</Button>
			</header>
			<div className={styles.pageScreenBody}>
				{shown === undefined ? (
					<div className={styles.paneEmpty}>{t("loading")}</div>
				) : (
					<PageFrame source={shown.source} title={title} />
				)}
			</div>
		</div>
	);
}

/** The name a listed row gives `thing`, when it is a name. */
function titleIn(rows: readonly { readonly thing: string; readonly name: string }[], thing: string) {
	const name = rows.find((row) => row.thing === thing)?.name;
	return name === undefined || name.trim() === "" ? undefined : name;
}
