// The Artifacts library: every artifact page, Markdown document, HTML widget and canvas below the place it is opened
// from, in projects, in Global and in sessions, the last changed first, with its place and when it changed; an artifact
// page also says its version, who saved it and whether it is shared (Pi Roam's own kinds keep none of these). A title
// search, a type and a place filter narrow it. A row opens in the view of the plugin it belongs to. New makes a
// document, a canvas or an artifact page in a project or Global and opens it.

import { Button, ButtonLink } from "@earendil-works/elanor-react";
import { type PersonId, PI_WORKSPACE, type Static, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	type AppProps,
	ArrowBackIcon,
	CodeIcon,
	DescriptionIcon,
	DraftIcon,
	EditIcon,
	ErrorLine,
	homePath,
	Menu,
	NotAvailable,
	useAction,
	useLinks,
	useMakeIn,
	useMessages,
	usePageSlot,
	usePerson,
	usePopup,
	useRolePlaces,
	useSelection,
	useTargetNames,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import styles from "./artifacts.module.css";
import { AllMade, type PageFormat, type PageId, PageKind, type PageSummary, PageView } from "./contract.ts";
import { JustMade } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** What a row can be, in the order the type filter shows them. */
const TYPES = ["document", "widget", "canvas", "page"] as const;

/** What a row is (one of `TYPES`). */
type MadeType = (typeof TYPES)[number];

/** Each kind's type; a kind not here is an artifact page. */
const TYPE_OF: Readonly<Record<string, MadeType>> = {
	[DocumentKind.name]: "document",
	[WidgetKind.name]: "widget",
	[BoardKind.name]: "canvas",
	[PageKind.name]: "page",
};

/** Each type's words, in the filter and as its icon's title. */
const TYPE_WORDS = {
	document: "typeDocument",
	widget: "typeWidget",
	canvas: "typeCanvas",
	page: "typePage",
} as const;

/**
 * One row of the library. `version`, `savedBy` and `format` are an artifact page's, missing for one not saved since
 * lists showed them.
 */
type Entry = {
	readonly thing: ThingId;
	readonly type: MadeType;
	readonly workspace: WorkspaceId;
	readonly place: string;
	readonly name: string;
	readonly savedAt: number;
	readonly version: number | undefined;
	readonly savedBy: string | undefined;
	readonly shared: boolean;
	readonly format: PageFormat | undefined;
};

/**
 * A place New can make something in: a project, or Global at Pi itself. Pi Roam's own documents and boards take an
 * Editor there (`builtIns`), an artifact page a Participant (`mayMake`).
 */
type Place = {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly mayMake: boolean;
	readonly builtIns: boolean;
};

/** What a role at a place lets its holder make there. */
function makesOf(role: string | undefined): Pick<Place, "mayMake" | "builtIns"> {
	const mayMake = role !== "viewer";
	return { mayMake, builtIns: mayMake && role !== "participant" };
}

/** Global and the projects the reader is in below `under`, Global first; `global` is Global's own id once known. */
function usePlaces(under: WorkspaceId): {
	readonly global: WorkspaceId | undefined;
	readonly places: readonly Place[];
} {
	const { t } = useMessages(messages);
	const held = useRolePlaces(under, { containers: true, makes: { name: PageKind.name } });
	const known = held.kind === "ready" ? held.rows : NO_ROWS;
	return useMemo(() => {
		// Global is Pi itself, the place whose path holds only itself: its real id (never `""`, which no address segment
		// takes), then every project the reader is in.
		const root = known.find((row) => row.path.length === 1 && row.path[0]?.workspace === row.workspace);
		const global: WorkspaceId | undefined = root?.workspace ?? (under === "" ? undefined : under);
		if (global === undefined) return { global, places: [] };
		const rest = known
			.filter((row) => row.workspace !== global)
			.map((row) => ({ workspace: row.workspace, name: row.name, ...makesOf(row.role) }));
		return {
			global,
			places: [{ workspace: global, name: t("globalPlace"), ...makesOf(root?.role) }, ...rest],
		};
	}, [known, under, t]);
}

/** New, with where it is saved: Global until another is picked, and no picker when there is one place alone. */
function NewThing({ under }: { readonly under: WorkspaceId }) {
	const { t } = useMessages(messages);
	const { places } = usePlaces(under);
	const [asked, setAsked] = useState<WorkspaceId>();
	const make = useMakeIn();
	const [, setMade] = usePageSlot(JustMade);
	const action = useAction();
	const links = useLinks();
	const popup = usePopup();
	const offered = places.filter((place) => place.mayMake);
	// A choice that is gone falls back to the first place.
	const place = offered.find((each) => each.workspace === asked) ?? offered[0];
	if (place === undefined) return null;
	const target = place.workspace;
	const makeBuiltIn = async (type: "document" | "canvas") => {
		const done = await action.run((ctx) =>
			type === "document"
				? make(target, DocumentKind, { name: t("newDocumentName"), input: {} }, ctx)
				: make(target, BoardKind, { name: t("newCanvasName"), input: {} }, ctx),
		);
		if (done.kind === "done")
			links.open({ kind: "thing", workspace: target, thing: done.value.thing }, { kind: "default" });
	};
	const makePage = async () => {
		const done = await action.run((ctx) =>
			make(target, PageKind, { name: t("newPageName"), input: { format: "markdown" } }, ctx),
		);
		if (done.kind !== "done") return;
		const thing = done.value.thing as PageId;
		setMade(thing);
		links.open({ kind: "thing", workspace: target, thing }, { kind: "view", view: PageView });
	};
	return (
		<>
			{offered.length < 2 ? null : (
				<label className={styles.newIn}>
					{t("newIn")}
					<select
						className={styles.placeFilter}
						value={target}
						onChange={(event) => setAsked(event.target.value as WorkspaceId)}
						data-artifacts-new-in=""
					>
						{offered.map((place) => (
							<option key={place.workspace} value={place.workspace}>
								{place.name}
							</option>
						))}
					</select>
				</label>
			)}
			<Menu.Root popup={popup}>
				<Menu.Trigger
					render={
						<Button data-artifacts-new="" hierarchy="primary" iconStart={<AddIcon />} pending={action.pending} />
					}
				>
					{t("newThing")}
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="end" sideOffset={4}>
						<Menu.Popup>
							{place.builtIns ? (
								<>
									<Menu.Item
										icon={<DraftIcon />}
										data-artifacts-new-document=""
										onClick={() => void makeBuiltIn("document")}
									>
										{t("typeDocument")}
									</Menu.Item>
									<Menu.Item
										icon={<EditIcon />}
										data-artifacts-new-canvas=""
										onClick={() => void makeBuiltIn("canvas")}
									>
										{t("typeCanvas")}
									</Menu.Item>
								</>
							) : null}
							<Menu.Item icon={<DescriptionIcon />} data-artifacts-new-page="" onClick={() => void makePage()}>
								{t("newArtifactPage")}
							</Menu.Item>
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
			<ErrorLine text={action.error} />
		</>
	);
}

/** The library's rows, with their search and their type and place filters. */
export function LibraryRows({ under, compact = false }: { readonly under: WorkspaceId; readonly compact?: boolean }) {
	const { t } = useMessages(messages);
	const { global: globalWorkspace } = usePlaces(under);
	const pages = useSelection(AllMade, { workspace: under });
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState("all");
	const [type, setType] = useState<MadeType | "all">("all");
	const action = useAction();
	const links = useLinks();

	const found = pages.kind === "ready" ? pages.rows : NO_ROWS;
	const names = useTargetNames({ workspaces: useMemo(() => [...new Set(found.map((row) => row.parent))], [found]) });
	const entries = useMemo(
		() =>
			found.map((row): Entry => {
				const parent = names.workspaces.get(row.parent);
				const name = parent?.name ?? "";
				const type = TYPE_OF[row.kind] ?? "page";
				// Only an artifact page's row carries a summary of this shape.
				const summary =
					type === "page" ? (row.summary as Static<typeof PageSummary.schema> | null | undefined) : undefined;
				return {
					thing: row.row as ThingId,
					type,
					workspace: row.parent,
					// A session's name reads like a project's, so it says which it is.
					place:
						row.parent === globalWorkspace
							? t("globalPlace")
							: parent?.kind === SessionWorkspace.name
								? t("inSession", name)
								: name,
					name: row.name,
					savedAt: row.touchedAt,
					version: summary?.version,
					savedBy: summary?.savedBy,
					shared: summary?.shared === true,
					format: summary?.format,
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
			.filter((entry) => type === "all" || entry.type === type)
			.filter((entry) => filter === "all" || entry.workspace === filter);
	}, [entries, query, filter, type]);
	const narrowed = query.trim() !== "" || filter !== "all" || type !== "all";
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
					aria-label={t("type")}
					value={type}
					onChange={(event) => setType(event.target.value as MadeType | "all")}
					data-artifacts-type-filter=""
				>
					<option value="all">{t("everyType")}</option>
					{TYPES.map((each) => (
						<option key={each} value={each}>
							{t(TYPE_WORDS[each])}
						</option>
					))}
				</select>
				<select
					className={styles.placeFilter}
					aria-label={t("place")}
					value={filter}
					onChange={(event) => setFilter(event.target.value)}
					data-artifacts-filter=""
				>
					<option value="all">{t("everyPlace")}</option>
					{filters.map(([workspace, name]) => (
						<option key={workspace} value={workspace}>
							{name}
						</option>
					))}
				</select>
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
						<li key={entry.thing}>
							<a
								className={styles.row}
								data-artifacts-library-row=""
								data-artifacts-type={entry.type}
								href={
									entry.type === "page"
										? links.href(
												{ kind: "thing", workspace: entry.workspace, thing: entry.thing },
												{ kind: "view", view: PageView },
											)
										: links.href(
												{ kind: "thing", workspace: entry.workspace, thing: entry.thing },
												// Not in this app, which shows only the library: where it opens by itself.
												{ kind: "default" },
											)
								}
							>
								<TypeIcon type={entry.type} format={entry.format} />
								<span className={styles.rowWords}>
									<span className={styles.rowName}>{entry.name}</span>
									<RowLine entry={entry} />
								</span>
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

/** The Artifacts app page: the heading with New, then the library. New stands apart from what narrows the list. */
export function LibraryPage({ root }: AppProps) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.libraryPage} data-artifacts-library-page="">
			<ButtonLink
				className={styles.toCoding}
				data-artifacts-to-coding=""
				hierarchy="tertiary"
				href={homePath([], CodingApp)}
				iconStart={<ArrowBackIcon />}
			>
				{t("toCoding")}
			</ButtonLink>
			<header className={styles.libraryHead}>
				<DescriptionIcon />
				<h2 className={styles.title}>{t("libraryTitle")}</h2>
				<span className={styles.spacer} />
				<NewThing under={root ?? PI_WORKSPACE} />
			</header>
			<LibraryRows under={root ?? PI_WORKSPACE} />
		</div>
	);
}

/**
 * What a row is, by its icon, the one its own plugin gives it; an artifact page whose format the list doesn't know yet
 * has the plain one.
 */
function TypeIcon({ type, format }: { readonly type: MadeType; readonly format: PageFormat | undefined }) {
	const { t } = useMessages(messages);
	if (type !== "page") {
		return (
			<span className={styles.rowIcon} title={t(TYPE_WORDS[type])}>
				{type === "document" ? <DraftIcon /> : type === "canvas" ? <EditIcon /> : <CodeIcon />}
			</span>
		);
	}
	const title = t(format === undefined ? "typePage" : format === "html" ? "htmlPage" : "markdownPage");
	return (
		<span className={styles.rowIcon} title={title} data-artifacts-format={format}>
			{format === "html" ? <CodeIcon /> : <DescriptionIcon />}
		</span>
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
