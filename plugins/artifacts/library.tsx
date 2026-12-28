// The Artifacts library: every page the reader can reach across their projects and Global, the newest save first, with
// its place, its revision count, when and who saved it last, and whether it is shared. A title search and a place
// filter narrow it; New makes a page in a chosen place. The rail draws the same rows compactly.

import { Button } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	type AppProps,
	DescriptionIcon,
	useAction,
	useLinks,
	useMakeIn,
	useMessages,
	useRolePlaces,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useMemo, useState } from "react";
import styles from "./artifacts.module.css";
import { type PageId, PageKind, PageView } from "./contract.ts";
import { messages } from "./messages.ts";

/** One page as the library lists it. */
type Entry = {
	readonly page: PageId;
	readonly workspace: WorkspaceId;
	readonly place: string;
	readonly name: string;
	readonly versions: number;
	readonly savedAt: number | undefined;
	readonly savedBy: string | undefined;
	readonly share: { readonly on: boolean; readonly slug?: string | undefined; readonly pin?: string | undefined };
};

/** A page with nothing known about it yet: it is listed from the moment it is found. */
const UNKNOWN = { versions: 0, savedAt: undefined, savedBy: undefined, share: { on: false } } as const;

/** A place the library reads: a project, or Global at Pi itself. */
type Place = { readonly workspace: WorkspaceId; readonly name: string; readonly mayMake: boolean };

/** The library's rows, with their search, their place filter and New. */
export function LibraryRows({ under, compact = false }: { readonly under: WorkspaceId; readonly compact?: boolean }) {
	const { t } = useMessages(messages);
	const places = useRolePlaces(under, { containers: true, makes: { name: PageKind.name } });
	const [entries, setEntries] = useState<ReadonlyMap<string, Entry>>(new Map());
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState("all");
	const make = useMakeIn();
	const action = useAction();
	const links = useLinks();

	// Global is Pi itself, the place whose path holds only itself: its real id (never `""`, which no address segment
	// takes), then every project the reader is in. Until that id is known, no place and no row is drawn.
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

	const report = useCallback((entry: Entry) => {
		setEntries((now) => {
			const kept = now.get(entry.page);
			if (kept !== undefined && same(kept, entry)) return now;
			const next = new Map(now);
			next.set(entry.page, entry);
			return next;
		});
	}, []);
	const forget = useCallback((page: string) => {
		setEntries((now) => {
			if (!now.has(page)) return now;
			const next = new Map(now);
			next.delete(page);
			return next;
		});
	}, []);

	const rows = useMemo(() => {
		const words = query.trim().toLowerCase();
		return [...entries.values()]
			.filter((entry) => words === "" || entry.name.toLowerCase().includes(words))
			.filter((entry) => (filter === "all" ? true : filter === "shared" ? entry.share.on : entry.place === filter))
			.sort((left, right) => (right.savedAt ?? 0) - (left.savedAt ?? 0) || left.name.localeCompare(right.name));
	}, [entries, query, filter]);

	return (
		<div className={styles.library} data-artifacts-library={compact ? "rail" : "page"}>
			{listed.map((place) => (
				<PlacePages key={place.workspace} place={place} onEntry={report} onGone={forget} />
			))}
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
					<option value={t("globalPlace")}>{t("globalPlace")}</option>
					{listed
						.filter((place) => place.workspace !== globalWorkspace && place.workspace !== under)
						.map((place) => (
							<option key={place.workspace} value={place.name}>
								{place.name}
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
									make(target, PageKind, { name: t("newPageName"), input: { source: "" } }, ctx),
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
			<ul className={styles.libraryList}>
				{rows.length === 0 ? (
					<li className={styles.paneEmpty} data-artifacts-library-empty="">
						{t("noPages")}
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
								<span className={styles.rowLine}>{columns(entry, t("shared"))}</span>
							</a>
						</li>
					))
				)}
			</ul>
		</div>
	);
}

/** The Artifacts app page: the heading, then the library. */
export function LibraryPage({ root }: AppProps) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.libraryPage} data-artifacts-library-page="">
			<header className={styles.libraryHead}>
				<DescriptionIcon />
				<h2 className={styles.pageScreenTitle}>{t("libraryTitle")}</h2>
			</header>
			<LibraryRows under={root ?? PI_WORKSPACE} />
		</div>
	);
}

/** One place's pages: a row per thing, each asking for its own stats. */
function PlacePages({
	place,
	onEntry,
	onGone,
}: {
	readonly place: Place;
	readonly onEntry: (entry: Entry) => void;
	readonly onGone: (page: string) => void;
}) {
	const things = useThings(place.workspace, { kind: PageKind });
	if (things.kind !== "ready") return null;
	// A place's list also carries the pages coming down to it from above; each row belongs to the place it lives in.
	const here = things.rows.filter((row) => row.from === null || row.from === place.workspace);
	return (
		<>
			{here.map((row) => (
				<PageStats
					key={row.thing}
					page={row.thing as PageId}
					workspace={place.workspace}
					place={place.name}
					name={row.name}
					onEntry={onEntry}
					onGone={onGone}
				/>
			))}
		</>
	);
}

/** Reports one page's row, at first with nothing known, then with its stats. Draws nothing. */
function PageStats({
	page,
	workspace,
	place,
	name,
	onEntry,
	onGone,
}: {
	readonly page: PageId;
	readonly workspace: WorkspaceId;
	readonly place: string;
	readonly name: string;
	readonly onEntry: (entry: Entry) => void;
	readonly onGone: (page: string) => void;
}) {
	const hold = useThing(PageKind, workspace, page, []);
	const action = useAction();
	const read = hold.kind === "ready" ? hold.held.can.read : undefined;
	useEffect(() => {
		onEntry({ page, workspace, place, name, ...UNKNOWN });
		return () => onGone(page);
	}, [page, workspace, place, name, onEntry, onGone]);
	useEffect(() => {
		if (read === undefined) return;
		let stopped = false;
		void (async () => {
			const done = await action.overlap((ctx) => read.stats({}, ctx));
			if (!stopped && done.kind === "done")
				onEntry({
					page,
					workspace,
					place,
					name,
					versions: done.value.versions,
					savedAt: done.value.savedAt,
					savedBy: done.value.savedBy,
					share: done.value.share,
				});
		})();
		return () => {
			stopped = true;
		};
	}, [read, page, workspace, place, name, onEntry, action]);
	return null;
}

/** Whether two rows of the same page say the same thing. */
function same(left: Entry, right: Entry): boolean {
	return (
		left.name === right.name &&
		left.place === right.place &&
		left.versions === right.versions &&
		left.savedAt === right.savedAt &&
		left.savedBy === right.savedBy &&
		left.share.on === right.share.on &&
		left.share.pin === right.share.pin
	);
}

/** The row's columns, in the order R35 names them: place, version count, who saved last and when, then the badge. */
function columns(entry: Entry, shared: string): string {
	const parts = [entry.place, `v${entry.versions}`, who(entry.savedBy), ago(entry.savedAt)];
	if (entry.share.on) parts.push(shared);
	return parts.filter((part) => part !== "").join(" · ");
}

/** Who saved last, as much of a caller key as a row has room for. */
function who(by: string | undefined): string {
	if (by === undefined || by.trim() === "") return "";
	const tail = by.slice(by.lastIndexOf(":") + 1);
	return tail.length <= 16 ? tail : `${tail.slice(0, 15)}…`;
}

/** When a save happened, in words short enough for a row. */
function ago(at: number | undefined): string {
	if (at === undefined) return "never";
	const minutes = Math.round((Date.now() - at) / 60_000);
	if (minutes < 1) return "now";
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.round(minutes / 60);
	if (hours < 24) return `${hours}h`;
	return `${Math.round(hours / 24)}d`;
}
