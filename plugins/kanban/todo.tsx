// The Kanban app: every board the person can reach, each with what needs them, so a person picks the board that is
// asking rather than opening chats. Computed from the boards themselves, never stored.

import { Heading, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	type RouteShape,
	useLinks,
	useMessages,
	useRolePlaces,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import styles from "./board.module.css";
import { lineOf, StateLine } from "./card-state.tsx";
import { type BoardId, BoardKind, BoardView, type Card, KanbanApp, type Status } from "./contract.ts";
import { messages } from "./messages.ts";
import { ReviewAnswer, useReviews } from "./review.tsx";
import { stageOf, stewardNeeds } from "./rules.ts";
import { useNow } from "./use-now.ts";

/** Which section of the app shows: what needs a person, every board, or what runs now. */
export type AppSection =
	| { readonly kind: "todo" }
	| { readonly kind: "boards" }
	| { readonly kind: "running" }
	| { readonly kind: "inbox" }
	| { readonly kind: "sessions" }
	| { readonly kind: "orchestrator" };

/** The app's piece of the address: `~boards` and `~running`, nothing for the To do list. */
export const appRoute: RouteShape<AppSection> = {
	parse: (segments) => {
		const [first] = segments;
		if (first === undefined || first === "~todo") return { value: { kind: "todo" }, inner: [] };
		if (first === "~boards" && segments.length === 1) return { value: { kind: "boards" }, inner: [] };
		if (first === "~running" && segments.length === 1) return { value: { kind: "running" }, inner: [] };
		if (first === "~inbox" && segments.length === 1) return { value: { kind: "inbox" }, inner: [] };
		if (first === "~sessions" && segments.length === 1) return { value: { kind: "sessions" }, inner: [] };
		if (first === "~orchestrator" && segments.length === 1) return { value: { kind: "orchestrator" }, inner: [] };
		return undefined;
	},
	format: (section) => (section.kind === "todo" ? [] : [`~${section.kind}`]),
};

/** One place's boards. */
type Place = { readonly workspace: WorkspaceId; readonly name: string };

/** What a board needs from a person right now. */
export type Needs = { readonly failed: number; readonly quiet: number; readonly review: number };

/** The app's page: a rail of sections beside the section's own list, the way a project cockpit reads. */
export function KanbanAppPage({ root, route }: AppProps<AppSection>) {
	const { t } = useMessages(messages);
	const links = useLinks();
	// The root's real id comes from the places list: at home the address names no workspace, and an empty id is not an
	// address. Until it is known nothing is drawn.
	const under = root ?? PI_WORKSPACE;
	const section = route.value;
	// Every place the reader can reach, not only those they could *make* a board in: reading a board has nothing to do
	// with being allowed to make one, and a participant saw no projects at all with the make filter here.
	const places = useRolePlaces(under, { containers: true });
	const known = places.kind === "ready" ? places.rows : [];
	const here = known.find((row) => row.path.length === 1 && row.path[0]?.workspace === row.workspace);
	const globalWorkspace: WorkspaceId | undefined = here?.workspace ?? (under === "" ? undefined : under);
	const listed: readonly Place[] =
		globalWorkspace === undefined
			? []
			: [
					{ workspace: globalWorkspace, name: t("global") },
					...known
						.filter((row) => row.workspace !== globalWorkspace)
						.map((row) => ({ workspace: row.workspace, name: row.name })),
				];
	const entry = (kind: AppSection["kind"], label: string) =>
		globalWorkspace === undefined ? null : (
			<a
				aria-current={section.kind === kind ? "page" : undefined}
				className={section.kind === kind ? styles.appRailHere : styles.appRailRow}
				data-kanban-section={kind}
				href={links.href(
					{ kind: "workspace", workspace: globalWorkspace },
					// A section with no segment of its own goes to the app's start; an empty piece is not an address.
					kind === "todo"
						? { kind: "app", app: KanbanApp }
						: { kind: "app", app: KanbanApp, piece: appRoute.format({ kind }) },
				)}
			>
				{label}
			</a>
		);
	return (
		<div className={styles.appPage} data-kanban-app="">
			<nav aria-label={t("todo")} className={styles.appRail}>
				{entry("todo", t("sectionTodo"))}
				{entry("boards", t("sectionBoards"))}
				{entry("running", t("sectionRunning"))}
				{entry("inbox", t("sectionInbox"))}
				{entry("sessions", t("sectionSessions"))}
				{entry("orchestrator", t("sectionOrchestrator"))}
			</nav>
			<div className={styles.appBody}>
				<header className={styles.appHead}>
					<Heading level={2} size={4}>
						{t(SECTION_TITLE[section.kind])}
					</Heading>
					<Text className={styles.meta}>{t(SECTION_ABOUT[section.kind])}</Text>
				</header>
				<ul className={styles.appList}>
					{listed.map((place) => (
						<PlaceBoards key={place.workspace} mode={section.kind} place={place} />
					))}
					<li className={styles.appHint}>
						<strong>{t(SECTION_EMPTY[section.kind])}</strong>
						{section.kind === "todo" || section.kind === "boards" ? <span>{t("appEmpty")}</span> : null}
					</li>
				</ul>
			</div>
		</div>
	);
}

/** One place's boards, each row asking its own board for its cards. */
export function PlaceBoards({ place, mode }: { readonly place: Place; readonly mode: AppSection["kind"] }) {
	const { t } = useMessages(messages);
	const boards = useThings(place.workspace, { kind: BoardKind });
	// A place's list also carries boards coming down to it from above; each row belongs to the place it lives in.
	const here =
		boards.kind === "ready" ? boards.rows.filter((row) => row.from === null || row.from === place.workspace) : [];
	if (here.length === 0) return null;
	return (
		<>
			{here.map((row) => {
				const board = row.thing as BoardId;
				if (mode === "boards") {
					return (
						<BoardRow
							board={board}
							key={row.thing}
							name={row.name}
							where={t("boardIn", place.name)}
							workspace={place.workspace}
						/>
					);
				}
				if (mode === "inbox") {
					return <BoardInbox board={board} key={row.thing} name={row.name} workspace={place.workspace} />;
				}
				if (mode === "sessions") {
					return <BoardSessions board={board} key={row.thing} name={row.name} workspace={place.workspace} />;
				}
				if (mode === "orchestrator") {
					return <BoardSteward board={board} key={row.thing} name={row.name} workspace={place.workspace} />;
				}
				return <BoardCards board={board} key={row.thing} mode={mode} name={row.name} workspace={place.workspace} />;
			})}
		</>
	);
}

/** One board's cards in a section — what needs a person, or what runs on it now — each linking to its card. */
function BoardCards({
	board,
	workspace,
	name,
	mode,
}: {
	readonly board: BoardId;
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly mode: AppSection["kind"];
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useThing(BoardKind, workspace, board, ["statuses", "cards"]);
	const at = useNow();
	const statuses = hold.kind === "ready" ? hold.held.data.statuses : [];
	const cards = hold.kind === "ready" ? hold.held.data.cards : [];
	const lines = new Map(cards.map((card) => [card.id, lineOf(card, cards, statuses, at, t)]));
	const shown =
		mode === "running"
			? cards.filter(
					(card) => !card.archived && card.problem === null && stageOf(statuses, card.status) === "working",
				)
			: needsCards(cards, statuses, at);
	if (shown.length === 0) return null;
	return (
		<>
			<li className={styles.appGroup} data-kanban-app-group={board as string}>
				{t("boardIn", name)}
			</li>
			{shown.map((card) => (
				<li className={styles.appRow} data-kanban-app-card={card.id} data-kanban-app-row="" key={card.id}>
					<a
						className={styles.appRowLink}
						href={links.href(
							{ kind: "thing", workspace, thing: board },
							{ kind: "view", view: BoardView, piece: ["card", card.id] },
						)}
					>
						<span className={styles.cardNumber}>#{card.number}</span> {card.title}
					</a>
					<RowLine line={lines.get(card.id)} />
				</li>
			))}
		</>
	);
}

/** A card's own line at the end of its row. */
function RowLine({ line }: { readonly line: ReturnType<typeof lineOf> }) {
	return <span className={styles.appCounts}>{line === undefined ? null : <StateLine line={line} />}</span>;
}

/** What each section is for, under its heading. */
const SECTION_ABOUT = {
	todo: "aboutTodo",
	boards: "aboutBoards",
	running: "aboutRunning",
	inbox: "aboutInbox",
	sessions: "aboutSessions",
	orchestrator: "aboutOrchestrator",
} as const;

/** What each section says when it lists nothing. */
const SECTION_EMPTY = {
	todo: "todoEmpty",
	boards: "boardsEmpty",
	running: "runningEmpty",
	inbox: "inboxEmpty",
	sessions: "sessionsEmpty",
	orchestrator: "orchestratorEmpty",
} as const;

/** Each section's heading in the reader's language. */
const SECTION_TITLE = {
	todo: "sectionTodo",
	boards: "sectionBoards",
	running: "sectionRunning",
	inbox: "sectionInbox",
	sessions: "sectionSessions",
	orchestrator: "sectionOrchestrator",
} as const;

/** The reviews a board waits on, read with the board's own read access and each drawn by the registered form. */
function BoardInbox({
	board,
	workspace,
	name,
}: {
	readonly board: BoardId;
	readonly workspace: WorkspaceId;
	readonly name: string;
}) {
	const { t } = useMessages(messages);
	const hold = useThing(BoardKind, workspace, board, ["statuses", "cards"]);
	const cards = hold.kind === "ready" ? hold.held.data.cards : [];
	const statuses = hold.kind === "ready" ? hold.held.data.statuses : [];
	const rows = useReviews(
		hold.kind === "ready" ? hold.held.can.read : undefined,
		cards.filter((card) => stageOf(statuses, card.status) === "review"),
	);
	if (rows === undefined || rows.length === 0) return null;
	return (
		<>
			<li className={styles.appGroup} data-kanban-app-group={board as string}>
				{t("boardIn", name)}
			</li>
			{rows.map((row) => {
				const card = cards.find((each) => each.id === row.card);
				return (
					<li
						className={styles.reviewBox}
						data-kanban-app-review={row.request}
						data-kanban-app-row=""
						key={row.request}
					>
						<ReviewAnswer
							otherwise={
								<span className={styles.appRowName}>
									{card === undefined ? row.summary : `#${card.number} ${card.title}`}
								</span>
							}
							request={row.request}
						/>
					</li>
				);
			})}
		</>
	);
}

/** The sessions a board's cards run in, each opening the session. */
function BoardSessions({
	board,
	workspace,
	name,
}: {
	readonly board: BoardId;
	readonly workspace: WorkspaceId;
	readonly name: string;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const now = useNow();
	const read = useThing(BoardKind, workspace, board, ["statuses", "cards"]);
	const cards = read.kind === "ready" ? read.held.data.cards : [];
	const statuses = read.kind === "ready" ? read.held.data.statuses : [];
	const shown = cards.filter(
		(card) => !card.archived && card.session !== null && stageOf(statuses, card.status) === "working",
	);
	if (shown.length === 0) return null;
	return (
		<>
			<li className={styles.appGroup} data-kanban-app-group={board as string}>
				{t("boardIn", name)}
			</li>
			{shown.map((card) => (
				<li className={styles.appRow} data-kanban-app-row="" data-kanban-app-session={card.id} key={card.id}>
					<a
						className={styles.appRowLink}
						href={links.href({ kind: "workspace", workspace: card.session as never })}
					>
						<span className={styles.cardNumber}>#{card.number}</span> {card.title}
					</a>
					<RowLine line={lineOf(card, cards, statuses, now, t)} />
				</li>
			))}
		</>
	);
}

/** Whether a board keeps a steward, and the way to its settings. */
function BoardSteward({
	board,
	workspace,
	name,
}: {
	readonly board: BoardId;
	readonly workspace: WorkspaceId;
	readonly name: string;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const read = useThing(BoardKind, workspace, board, ["config"]);
	// `config` is given by the settings tick: a reader who cannot see the settings sees nothing here rather than a
	// false "no steward", and no link into a settings face they cannot open.
	if (read.kind !== "ready" || read.held.can.settings === undefined) return null;
	return (
		<>
			<li className={styles.appGroup} data-kanban-app-group={board as string}>
				{t("boardIn", name)}
			</li>
			<li className={styles.appRow} data-kanban-app-row="" data-kanban-app-steward={board as string}>
				<span className={styles.appRowName}>
					{read.held.data.config.steward ? t("stewardWatches") : t("stewardNone")}
				</span>
				<a
					className={styles.linkButton}
					href={links.href({ kind: "thing", workspace, thing: board }, { kind: "settings" })}
				>
					{t("orchestratorOpen")}
				</a>
			</li>
		</>
	);
}

/** The cards a person has to act on: failures first, then silenced agents, then work to land. */
export function needsCards(cards: readonly Card[], statuses: readonly Status[], at: number): readonly Card[] {
	const needs = stewardNeeds(cards, statuses, at);
	return [...needs.failed, ...needs.quiet, ...needs.review];
}

/** One board's row: its name, its place, and what it needs. */
function BoardRow({
	board,
	workspace,
	name,
	where,
}: {
	readonly board: BoardId;
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly where: string;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useThing(BoardKind, workspace, board, ["statuses", "cards"]);
	const now = useNow();
	const needs = hold.kind === "ready" ? needsOf(hold.held.data.cards, hold.held.data.statuses, now) : undefined;
	const total = needs === undefined ? 0 : needs.failed + needs.quiet + needs.review;
	return (
		<li className={styles.appRow} data-kanban-app-board={board as string} data-kanban-app-row="">
			<a
				className={styles.appRowLink}
				href={links.href({ kind: "thing", workspace, thing: board }, { kind: "default" })}
			>
				<span className={styles.appRowName}>{name}</span>
			</a>
			<span className={styles.meta}>{where}</span>
			{needs === undefined ? null : total === 0 ? (
				<span className={styles.appQuiet} data-kanban-app-nothing="">
					{t("appNothingNeeded")}
				</span>
			) : (
				<span className={styles.appCounts} data-kanban-app-counts="">
					{[
						needs.failed === 0 ? null : t("appFailed", needs.failed),
						needs.quiet === 0 ? null : t("appQuiet", needs.quiet),
						needs.review === 0 ? null : t("appReview", needs.review),
					]
						.filter((each) => each !== null)
						.join(" · ")}
				</span>
			)}
		</li>
	);
}

/** A board's live cards by what needs a person: a failure, a silenced agent, a card to land. */
export function needsOf(cards: readonly Card[], statuses: readonly Status[], at: number): Needs {
	const needs = stewardNeeds(cards, statuses, at);
	return { failed: needs.failed.length, quiet: needs.quiet.length, review: needs.review.length };
}

/** The coding rail's To do section: the same board rows as the app, drawn compactly from the rail's place. */
export function BoardsRail({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const places = useRolePlaces(root, { containers: true });
	const known = places.kind === "ready" ? places.rows : [];
	const listed: readonly Place[] = [
		{ workspace: root, name: t("global") },
		...known.filter((row) => row.workspace !== root).map((row) => ({ workspace: row.workspace, name: row.name })),
	];
	const links = useLinks();
	return (
		<div data-kanban-rail="">
			{listed.map((place) => (
				<PlaceBoards key={place.workspace} mode="boards" place={place} />
			))}
			<a
				className={styles.meta}
				href={links.href({ kind: "workspace", workspace: root }, { kind: "app", app: KanbanApp })}
			>
				{t("allBoards")}
			</a>
		</div>
	);
}
