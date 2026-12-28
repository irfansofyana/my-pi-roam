// The Artifacts library: every page below the place it is opened from, in projects, in Global and in sessions (where an
// agent makes one unless told otherwise), the newest save first, with its place, its version, when and who saved it
// last, and whether it is shared. A title search and a place filter narrow it; New makes a page in a project or Global.

import { Button } from "@earendil-works/elanor-react";
import { type PersonId, PI_WORKSPACE, type Static, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	type AppProps,
	DescriptionIcon,
	ErrorLine,
	NotAvailable,
	useAction,
	useLinks,
	useMakeIn,
	useMessages,
	usePerson,
	useRolePlaces,
	useSelection,
	useTargetNames,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import styles from "./artifacts.module.css";
import { AllPages, type PageId, PageKind, type PageSummary, PageView } from "./contract.ts";
import { messages } from "./messages.ts";

/** One page as the library lists it. `version` and `savedBy` are missing for a page not saved since lists showed them. */
type Entry = {
	readonly page: PageId;
	readonly workspace: WorkspaceId;
	readonly place: string;
	readonly name: string;
	readonly savedAt: number;
	readonly version: number | undefined;
	readonly savedBy: string | undefined;
	readonly shared: boolean;
};

/** A place New can make a page in: a project, or Global at Pi itself. */
type Place = { readonly workspace: WorkspaceId; readonly name: string; readonly mayMake: boolean };

/** The library's rows, with their search, their place filter and New. */
export function LibraryRows({ under, compact = false }: { readonly under: WorkspaceId; readonly compact?: boolean }) {
	const { t } = useMessages(messages);
	const places = useRolePlaces(under, { containers: true, makes: { name: PageKind.name } });
	const pages = useSelection(AllPages, { workspace: under });
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState("all");
	const make = useMakeIn();
	const action = useAction();
	const links = useLinks();

	// Global is Pi itself, the place whose path holds only itself: its real id (never `""`, which no address segment
	// takes), then every project the reader is in.
	const known = places.kind === "ready" ? places.rows : [];
	const root = known.find((row) => row.path.length === 1 && row.path[0]?.workspace === row.workspace);
	const globalWorkspace: WorkspaceId | undefined = root?.workspace ?? (under === "" ? undefined : under);
	const listed: readonly Place[] = useMemo(() => {
		if (globalWorkspace === undefined) return [];
		const global: Place = { workspace: globalWorkspace, name: t("globalPlace"), mayMake: root?.role !== "viewer" };
		const rest = known
			.filter((row) => row.workspace !== globalWorkspace)
			.map((row) => ({ workspace: row.workspace, name: row.name, mayMake: row.role !== "viewer" }));
		return [global, ...rest];
	}, [known, globalWorkspace, root, t]);
	// New asks for a place; it starts at Global and falls back there when the choice is gone.
	const [asked, setAsked] = useState<WorkspaceId | undefined>(undefined);
	const target: WorkspaceId | undefined = listed.some((place) => place.workspace === asked)
		? (asked as WorkspaceId)
		: globalWorkspace;

	const found = pages.kind === "ready" ? pages.rows : NO_ROWS;
	const names = useTargetNames({ workspaces: useMemo(() => [...new Set(found.map((row) => row.parent))], [found]) });
	const entries = useMemo(
		() =>
			found.map((row): Entry => {
				const summary = row.summary as Static<typeof PageSummary.schema> | null | undefined;
				return {
					page: row.row as PageId,
					workspace: row.parent,
					place:
						row.parent === globalWorkspace ? t("globalPlace") : (names.workspaces.get(row.parent)?.name ?? ""),
					name: row.name,
					savedAt: row.touchedAt,
					version: summary?.version,
					savedBy: summary?.savedBy,
					shared: summary?.shared === true,
				};
			}),
		[found, names, globalWorkspace, t],
	);
	const filters = useMemo(
		() => [...new Map(entries.map((entry) => [entry.workspace, entry.place]))].filter(([, name]) => name !== ""),
		[entries],
	);
	const rows = useMemo(() => {
		const words = query.trim().toLowerCase();
		return entries
			.filter((entry) => words === "" || entry.name.toLowerCase().includes(words))
			.filter((entry) => filter === "all" || (filter === "shared" ? entry.shared : entry.workspace === filter));
	}, [entries, query, filter]);
	const narrowed = query.trim() !== "" || filter !== "all";
	const moreAfter = pages.kind === "ready" && pages.moreAfter;
	// The list comes a page at a time: a search looks through all of it.
	const more = useEffectEvent(() => {
		if (pages.kind === "ready") void action.overlap((ctx) => pages.more(ctx));
	});
	useEffect(() => {
		if (narrowed && moreAfter && found.length > 0) more();
	}, [narrowed, moreAfter, found]);

	return (
		<div className={styles.library} data-artifacts-library={compact ? "rail" : "page"}>
			<div className={styles.libraryBar}>
				<input
					className={styles.search}
					type="search"
					aria-label={t("search")}
					placeholder={t("search")}
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					data-artifacts-search=""
				/>
				<select
					className={styles.placeFilter}
					aria-label={t("place")}
					value={filter}
					onChange={(event) => setFilter(event.target.value)}
					data-artifacts-filter=""
				>
					<option value="all">{t("everyPlace")}</option>
					<option value="shared">{t("sharedOnly")}</option>
					{filters.map(([workspace, name]) => (
						<option key={workspace} value={workspace}>
							{name}
						</option>
					))}
				</select>
				{compact || target === undefined ? null : (
					<>
						<select
							className={styles.placeFilter}
							aria-label={t("newIn")}
							value={target}
							onChange={(event) => setAsked(event.target.value as WorkspaceId)}
							data-artifacts-new-in=""
						>
							{listed
								.filter((place) => place.mayMake)
								.map((place) => (
									<option key={place.workspace} value={place.workspace}>
										{place.name}
									</option>
								))}
						</select>
						<Button
							data-artifacts-new=""
							hierarchy="primary"
							iconStart={<AddIcon />}
							pending={action.pending}
							onClick={async () => {
								const done = await action.run((ctx) =>
									make(target, PageKind, { name: t("newPageName"), input: { format: "markdown" } }, ctx),
								);
								if (done.kind === "done")
									links.open(
										{ kind: "thing", workspace: target, thing: done.value.thing as PageId },
										{ kind: "view", view: PageView },
									);
							}}
						>
							{t("newPage")}
						</Button>
					</>
				)}
			</div>
			{pages.kind === "unavailable" ? <NotAvailable /> : null}
			{pages.kind === "failed" ? <ErrorLine text={pages.error} /> : null}
			{pages.kind === "loading" ? <div className={styles.paneEmpty}>{t("loading")}</div> : null}
			<ul className={styles.libraryList}>
				{pages.kind !== "ready" ? null : rows.length === 0 ? (
					<li className={styles.paneEmpty} data-artifacts-library-empty="">
						{t(narrowed ? "noMatches" : "noPages")}
					</li>
				) : (
					rows.map((entry) => (
						<li key={entry.page}>
							<a
								className={styles.row}
								data-artifacts-library-row=""
								href={links.href(
									{ kind: "thing", workspace: entry.workspace, thing: entry.page },
									{ kind: "view", view: PageView },
								)}
							>
								<DescriptionIcon />
								<span className={styles.rowName}>{entry.name}</span>
								<RowLine entry={entry} />
							</a>
						</li>
					))
				)}
			</ul>
			{moreAfter ? (
				<Button hierarchy="tertiary" pending={action.pending} data-artifacts-more="" onClick={more}>
					{t("more")}
				</Button>
			) : null}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** No rows: one array, so what is made from them stays the same while the list loads. */
const NO_ROWS: readonly never[] = [];

/** The Artifacts app page: the heading, then the library. */
export function LibraryPage({ root }: AppProps) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.libraryPage} data-artifacts-library-page="">
			<header className={styles.libraryHead}>
				<DescriptionIcon />
				<h2 className={styles.title}>{t("libraryTitle")}</h2>
			</header>
			<LibraryRows under={root ?? PI_WORKSPACE} />
		</div>
	);
}

/** The row's columns, in the order R35 names them: place, version, who saved last and when, then the badge. */
function RowLine({ entry }: { readonly entry: Entry }) {
	const { t } = useMessages(messages);
	const by = useSavedBy(entry.savedBy);
	const version = entry.version === undefined ? "" : `v${entry.version}`;
	const parts = [entry.place, version, by, ago(entry.savedAt), entry.shared ? t("shared") : ""];
	return <span className={styles.rowLine}>{parts.filter((part) => part !== "").join(" · ")}</span>;
}

/**
 * The name of the person who saved last. None for an agent (the row names its session), and for another person's save
 * when the reader is no owner: only a person themself and the owners may read a name.
 */
function useSavedBy(key: string | undefined): string {
	const person = key?.startsWith(PERSON) === true ? (key.slice(PERSON.length) as PersonId) : undefined;
	const hold = usePerson(person, ["info"]);
	return hold.kind === "ready" ? hold.held.data.info.name : "";
}

/** What a person's caller key starts with. */
const PERSON = "person:";

/** When a save happened, in words short enough for a row. */
function ago(at: number): string {
	const minutes = Math.round((Date.now() - at) / 60_000);
	if (minutes < 1) return "now";
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.round(minutes / 60);
	if (hours < 24) return `${hours}h`;
	return `${Math.round(hours / 24)}d`;
}
