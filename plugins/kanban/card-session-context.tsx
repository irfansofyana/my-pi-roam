// A card's context in its Threads session row: a compact link opening the board with that card's panel selected.
// It renders nothing for ordinary sessions, projects without a board, or when the reader cannot read the card.

import { useLinks, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import type { SessionContextProps } from "../threads/contract.web.ts";
import styles from "./board.module.css";
import { BoardKind, BoardView } from "./contract.ts";

export function CardSessionContext({ session, workspace, name }: SessionContextProps) {
	const boards = useThings(workspace, { kind: BoardKind });
	const board = boards.kind === "ready" ? boards.rows[0] : undefined;
	const held = useThing(BoardKind, workspace, board?.thing as never, ["cards"]);
	const links = useLinks();
	if (board === undefined || held.kind !== "ready") return null;
	const card = held.held.data.cards.find((each) => each.session === session && !each.archived);
	if (card === undefined) return null;
	const href = links.href(
		{ kind: "thing", workspace, thing: board.thing as never },
		{ kind: "view", view: BoardView, piece: { card: card.id } as never },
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
