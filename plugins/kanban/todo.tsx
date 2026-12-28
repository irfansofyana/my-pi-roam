// The Kanban app: every board the person can reach, each with what needs them, so a person picks the board that is
// asking rather than opening chats. Computed from the boards themselves, never stored.

import { Heading } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	useLinks,
	useMessages,
	useRolePlaces,
	useThing,
	useThings,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import styles from "./board.module.css";
import { type BoardId, BoardKind, type Card, KanbanApp, type Status } from "./contract.ts";
import { messages } from "./messages.ts";
import { QUIET_MS, stageOf } from "./rules.ts";

/** One place's boards. */
type Place = { readonly workspace: WorkspaceId; readonly name: string };

/** What a board needs from a person right now. */
export type Needs = { readonly failed: number; readonly quiet: number; readonly review: number };

/** The app's page: boards by place, each row saying how much it needs you. */
export function KanbanAppPage({ root }: AppProps) {
	const { t } = useMessages(messages);
	const under = root ?? PI_WORKSPACE;
	const places = useRolePlaces(under, { containers: true, makes: { name: BoardKind.name } });
	const known = places.kind === "ready" ? places.rows : [];
	const listed: readonly Place[] = [
		{ workspace: under, name: t("global") },
		...known.filter((row) => row.workspace !== under).map((row) => ({ workspace: row.workspace, name: row.name })),
	];
	return (
		<div className={styles.appPage} data-kanban-app="">
			<header className={styles.appHead}>
				<ViewColumn2Icon />
				<Heading level={2} size={3}>
					{t("todo")}
				</Heading>
			</header>
			<ul className={styles.appList}>
				{listed.map((place) => (
					<PlaceBoards key={place.workspace} place={place} />
				))}
			</ul>
		</div>
	);
}

/** One place's boards, each row asking its own board for its cards. */
export function PlaceBoards({ place }: { readonly place: Place }) {
	const { t } = useMessages(messages);
	const boards = useThings(place.workspace, { kind: BoardKind });
	// A place's list also carries boards coming down to it from above; each row belongs to the place it lives in.
	const here =
		boards.kind === "ready" ? boards.rows.filter((row) => row.from === null || row.from === place.workspace) : [];
	if (here.length === 0) return null;
	return (
		<>
			{here.map((row) => (
				<BoardRow
					board={row.thing as BoardId}
					key={row.thing}
					name={row.name}
					where={t("boardIn", place.name)}
					workspace={place.workspace}
				/>
			))}
		</>
	);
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
	const needs = hold.kind === "ready" ? needsOf(hold.held.data.cards, hold.held.data.statuses) : undefined;
	const total = needs === undefined ? 0 : needs.failed + needs.quiet + needs.review;
	return (
		<li className={styles.appRow} data-kanban-app-board={board as string}>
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
export function needsOf(cards: readonly Card[], statuses: readonly Status[]): Needs {
	const active = cards.filter((card) => !card.archived);
	return {
		failed: active.filter((card) => card.problem !== null).length,
		quiet: active.filter(
			(card) =>
				card.problem === null &&
				stageOf(statuses, card.status) === "working" &&
				card.progressAt !== null &&
				Date.now() - card.progressAt > QUIET_MS,
		).length,
		review: active.filter((card) => card.problem === null && stageOf(statuses, card.status) === "review").length,
	};
}

/** The coding rail's To do section: the same board rows as the app, drawn compactly from the rail's place. */
export function BoardsRail({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const places = useRolePlaces(root, { containers: true, makes: { name: BoardKind.name } });
	const known = places.kind === "ready" ? places.rows : [];
	const listed: readonly Place[] = [
		{ workspace: root, name: t("global") },
		...known.filter((row) => row.workspace !== root).map((row) => ({ workspace: row.workspace, name: row.name })),
	];
	const links = useLinks();
	return (
		<div data-kanban-rail="">
			{listed.map((place) => (
				<PlaceBoards key={place.workspace} place={place} />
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
