// A card's context in its Threads session row: a compact link opening the board with that card's panel selected.
// It renders nothing for ordinary sessions, projects without a board, or when the reader cannot read the card.

import { useHeldEach, useLinks, useThings } from "@earendil-works/pi-roam/v1/web";
import type { SessionContextProps } from "../threads/contract.web.ts";
import styles from "./board.module.css";
import { BoardKind, BoardView } from "./contract.ts";

export function CardSessionContext({ session, workspace, name }: SessionContextProps) {
	const boards = useThings(workspace, { kind: BoardKind });
	const rows = boards.kind === "ready" ? boards.rows : [];
	// Every board the project can reach, held at once: the session's card may be on any of them, and reading the
	// farthest-above board alone would lose the link for the rest.
	const holds = useHeldEach(
		BoardKind.contract,
		rows.map((row) => ({ workspace: row.from ?? workspace, thing: row.thing })),
		["cards"] as const,
	);
	const links = useLinks();
	const at = holds.findIndex(
		(held) =>
			held.kind === "ready" && held.held.data.cards.some((card) => card.session === session && !card.archived),
	);
	const board = rows[at];
	const held = holds[at];
	if (board === undefined || held === undefined || held.kind !== "ready") return null;
	const card = held.held.data.cards.find((each) => each.session === session && !each.archived);
	if (card === undefined) return null;
	const href = links.href(
		{ kind: "thing", workspace: board.from ?? workspace, thing: board.thing as never },
		{ kind: "view", view: BoardView, piece: ["card", card.id] },
	);
	return (
		<a
			className={styles.cardContext}
			data-kanban-board={board.thing}
			data-kanban-session-card={card.id}
			href={href}
			title={name}
		>
			#{card.number} {card.title} · {board.name}
		</a>
	);
}
