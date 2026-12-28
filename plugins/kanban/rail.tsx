// The coding rail's Kanban parts: an app link in the top actions, and what a board's row in the Projects tree says at
// its end, so a person sees which board wants them without opening it.

import { ButtonLink } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useLinks, useMessages, useThing, ViewColumn2Icon } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailRow, CodingRailSection, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import styles from "./board.module.css";
import { type CardLine, StateLine } from "./card-state.tsx";
import { type BoardId, BoardKind, type Card, KanbanApp, type Status } from "./contract.ts";
import { messages } from "./messages.ts";
import { kanbanPlugin } from "./plugin.ts";
import { isIdle, stageOf, stewardNeeds } from "./rules.ts";
import { useNow } from "./use-now.ts";

/** Opens the Kanban app from the coding rail's top actions. */
function KanbanRailOpen({ root }: { readonly root: WorkspaceId; readonly model?: unknown }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const href = links.href({ kind: "workspace", workspace: root }, { kind: "app", app: KanbanApp });
	return (
		<ButtonLink data-kanban-rail-open="" hierarchy="tertiary" href={href} iconStart={<ViewColumn2Icon />}>
			{t("todo")}
		</ButtonLink>
	);
}

/** The coding rail's Kanban entry, below New, Automations and Artifacts. */
export const KANBAN_RAIL: readonly CodingRailSection[] = [
	{
		slot: "header",
		part: kanbanPlugin.id("rail-open"),
		order: 3,
		component: KanbanRailOpen,
	},
];

/** A board's row end: its count, once the board is read. A board the reader only manages is not opened for it. */
function BoardRowEnd({ row }: { readonly row: RailRow }) {
	if (row.kind !== "thing" || !row.letIn) return null;
	return <BoardCount board={row.thing as BoardId} workspace={row.from ?? row.workspace} />;
}

function BoardCount({ board, workspace }: { readonly board: BoardId; readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const now = useNow();
	const hold = useThing(BoardKind, workspace, board, ["statuses", "cards"]);
	if (hold.kind !== "ready") return null;
	const { cards, statuses } = hold.held.data;
	const { failed, quiet, review } = stewardNeeds(cards, statuses, now);
	const running = cards.filter((card) => isRunning(card, statuses)).length;
	const waiting = new Set([...failed, ...quiet, ...review].map((card) => card.id)).size;
	const line: CardLine | undefined =
		waiting > 0
			? { tone: failed.length > 0 ? "negative" : "warning", text: t("railNeeds", waiting) }
			: running > 0
				? { tone: "live", text: t("railRunning", running) }
				: undefined;
	if (line === undefined) return null;
	const why = [
		failed.length === 0 ? null : t("appFailed", failed.length),
		quiet.length === 0 ? null : t("appQuiet", quiet.length),
		review.length === 0 ? null : t("appReview", review.length),
		running === 0 ? null : t("railRunning", running),
	].filter((each) => each !== null);
	return (
		<span className={styles.railCount} data-kanban-rail-count={line.tone} title={why.join(" · ")}>
			<StateLine line={line} />
		</span>
	);
}

/** Whether an agent is on `card` now, or being put on it. */
function isRunning(card: Card, statuses: readonly Status[]): boolean {
	return (
		!card.archived &&
		card.problem === null &&
		stageOf(statuses, card.status) === "working" &&
		(card.job !== null || !isIdle(card, statuses))
	);
}

/** How a board's row looks in the rail's tree: its kind's own icon, and what waits on it at the end. */
export const KANBAN_RAIL_ROWS: readonly CodingRailRow[] = [{ kind: BoardKind.name, line: BoardRowEnd }];
