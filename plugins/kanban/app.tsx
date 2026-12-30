// The Kanban app: one page of every board the person can reach, each with the cards that need them and those at work.
// A board is where the work is done, so this page only leads to one. Computed from the boards themselves, never stored.

import { Button, ButtonLink, Heading, IconButton, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	type AppProps,
	ArrowBackIcon,
	ErrorLine,
	homePath,
	type RouteShape,
	SettingsIcon,
	useAction,
	useLinks,
	useMakeIn,
	useMessages,
	useRolePlaces,
	useSheet,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import styles from "./board.module.css";
import { lineOf, StateLine } from "./card-state.tsx";
import { type BoardId, BoardKind, type Card, type Status } from "./contract.ts";
import { cardInCoding, IN_CODING } from "./links.ts";
import { messages } from "./messages.ts";
import { type Place, useBoardsOf, usePlaces } from "./places.ts";
import { isRunning, stewardNeeds } from "./rules.ts";
import { BoardSettingsSheet, settingsSheet } from "./settings.tsx";
import { useNow } from "./use-now.ts";

/** How many cards a board shows here; the rest are on the board. */
const ROWS_MAX = 6;

/** The sections the app had before it was one page: their addresses still open it. */
const OLD_SECTIONS: ReadonlySet<string> = new Set([
	"~todo",
	"~boards",
	"~running",
	"~inbox",
	"~sessions",
	"~orchestrator",
]);

/** The app's piece of the address: none. */
export const appRoute: RouteShape<null> = {
	parse: (segments) =>
		segments.length === 0 || (segments.length === 1 && OLD_SECTIONS.has(segments[0]!))
			? { value: null, inner: [] }
			: undefined,
	format: () => [],
};

/** The app's page. At a project with no board (`focus`), it offers to make one first. */
export function KanbanAppPage({ root, focus }: AppProps<null>) {
	const { t } = useMessages(messages);
	const under = root ?? PI_WORKSPACE;
	const places = usePlaces(under);
	const makes = useRolePlaces(under, { containers: true, makes: { name: BoardKind.name } });
	const mayMake = new Set(makes.kind === "ready" ? makes.rows.map((row) => row.workspace) : []);
	const projects = places.filter((place) => !place.top && mayMake.has(place.workspace));
	const here = focus?.kind === "workspace" ? projects.find((one) => one.workspace === focus.workspace) : undefined;
	return (
		<div className={styles.appPage} data-kanban-app="">
			<ButtonLink
				className={styles.toCoding}
				data-kanban-to-coding=""
				hierarchy="tertiary"
				href={homePath([], IN_CODING.app)}
				iconStart={<ArrowBackIcon />}
			>
				{t("toCoding")}
			</ButtonLink>
			<header className={styles.appHead}>
				<Heading level={2} size={4}>
					{t("allBoards")}
				</Heading>
				<Text className={styles.meta}>{t("aboutBoards")}</Text>
			</header>
			{here === undefined ? null : <NoBoard loud place={here} />}
			<ul className={styles.appList}>
				{places.map((place) => (
					<PlaceBoards key={place.workspace} place={place} />
				))}
				<li className={styles.appHint}>{t("boardsEmpty")}</li>
			</ul>
			<section className={styles.appWithout}>
				<Heading level={3} size={6}>
					{t("withoutBoard")}
				</Heading>
				{projects
					.filter((place) => place !== here)
					.map((place) => (
						<NoBoard key={place.workspace} place={place} />
					))}
			</section>
		</div>
	);
}

/** A project that has no board, with the way to make one; nothing for one that has. */
function NoBoard({ place, loud = false }: { readonly place: Place; readonly loud?: boolean }) {
	const { t } = useMessages(messages);
	const boards = useBoardsOf(place.workspace);
	const make = useMakeIn();
	const action = useAction();
	const links = useLinks();
	if (boards === undefined || boards.length > 0) return null;
	const add = async () => {
		const done = await action.run((ctx) =>
			make(place.workspace, BoardKind, { name: t("kindTitle"), input: {} }, ctx),
		);
		if (done.kind === "done")
			links.open({ kind: "thing", workspace: place.workspace, thing: done.value.thing }, IN_CODING);
	};
	return (
		<div className={loud ? styles.appOffer : styles.appBare} data-kanban-app-without={place.workspace}>
			<span className={styles.appRowName}>{loud ? t("noBoardHere", place.name) : place.name}</span>
			<Button
				data-kanban-app-make=""
				density="compact"
				hierarchy={loud ? "primary" : "tertiary"}
				iconStart={<AddIcon />}
				onClick={() => void add()}
				pending={action.pending}
			>
				{t("makeBoard")}
			</Button>
			<ErrorLine text={action.error} />
		</div>
	);
}

/** One place's own boards. */
function PlaceBoards({ place }: { readonly place: Place }) {
	const { t } = useMessages(messages);
	return (useBoardsOf(place.workspace) ?? []).map((row) => (
		<BoardOverview
			board={row.thing as BoardId}
			key={row.thing}
			name={row.name}
			where={place.top ? t("global") : place.name}
			workspace={place.workspace}
		/>
	));
}

/** One board: its name, its settings, and its cards that need the person or are at work, each opening on the board. */
function BoardOverview({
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
	const sheet = useSheet();
	const hold = useThing(BoardKind, workspace, board, ["statuses", "cards"]);
	const now = useNow();
	const { cards, statuses } = hold.kind === "ready" ? hold.held.data : { cards: [], statuses: [] };
	const needs = needsCards(cards, statuses, now);
	const running = cards.filter((card) => isRunning(card, statuses) && !needs.includes(card));
	const shown = [...needs, ...running];
	const target = { kind: "thing", workspace, thing: board } as const;
	return (
		<li className={styles.appBoard} data-kanban-app-board={board} data-kanban-app-row="">
			<div className={styles.appBoardHead}>
				<a className={styles.appBoardName} href={links.href(target, IN_CODING)}>
					{name}
				</a>
				<span className={styles.meta}>{where}</span>
				<span className={styles.appCounts} data-kanban-app-counts="" data-needs={needs.length > 0 ? "" : undefined}>
					{hold.kind !== "ready"
						? null
						: [
								needs.length === 0 ? t("appNothingNeeded") : t("railNeeds", needs.length),
								running.length === 0 ? null : t("railRunning", running.length),
							]
								.filter((each) => each !== null)
								.join(" · ")}
				</span>
				{hold.kind === "ready" && hold.held.can.settings !== undefined ? (
					<IconButton
						aria-label={t("boardSettingsOf", name)}
						data-kanban-app-settings=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => sheet.open(settingsSheet(board))}
						title={t("boardSettings")}
					>
						<SettingsIcon />
					</IconButton>
				) : null}
			</div>
			{shown.length === 0 ? null : (
				<ul className={styles.appCards}>
					{shown.slice(0, ROWS_MAX).map((card) => {
						const line = lineOf(card, cards, statuses, now, t);
						return (
							<li key={card.id}>
								<a
									className={styles.appCard}
									data-kanban-app-card={card.id}
									href={links.href(target, cardInCoding(card.id))}
								>
									<span className={styles.appCardTitle}>
										<span className={styles.cardNumber}>#{card.number}</span> {card.title}
									</span>
									{line === undefined ? null : <StateLine line={line} />}
								</a>
							</li>
						);
					})}
					{shown.length <= ROWS_MAX ? null : (
						<li>
							<a className={styles.appCard} href={links.href(target, IN_CODING)}>
								{t("moreOnBoard", shown.length - ROWS_MAX)}
							</a>
						</li>
					)}
				</ul>
			)}
			{sheet.isOpen(settingsSheet(board)) ? (
				<BoardSettingsSheet board={board} name={name} onClose={sheet.close} workspace={workspace} />
			) : null}
		</li>
	);
}

/** The cards a person has to act on: failures first, then agents that stopped or went silent, then work to land. */
export function needsCards(cards: readonly Card[], statuses: readonly Status[], at: number): readonly Card[] {
	const needs = stewardNeeds(cards, statuses, at);
	return [...needs.failed, ...needs.stopped, ...needs.quiet, ...needs.review];
}
