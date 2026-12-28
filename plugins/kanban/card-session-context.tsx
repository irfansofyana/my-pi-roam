// A card's context in its Threads session row: what the card says about itself now, linked to its panel on the board.
// The row's own name already carries the card's number and title, so the link never repeats them.
// It renders nothing for ordinary sessions, projects without a board, or when the reader cannot read the card.

import { useHeldEach, useLinks, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import type { SessionContextProps } from "../threads/contract.web.ts";
import styles from "./board.module.css";
import { lineOf, StateLine } from "./card-state.tsx";
import { BoardKind, BoardView } from "./contract.ts";
import { messages } from "./messages.ts";
import { useNow } from "./use-now.ts";

export function CardSessionContext({ session, workspace }: SessionContextProps) {
	const { t } = useMessages(messages);
	const now = useNow();
	const boards = useThings(workspace, { kind: BoardKind });
	const rows = boards.kind === "ready" ? boards.rows : [];
	// Every board the project can reach, held at once: the session's card may be on any of them, and reading the
	// farthest-above board alone would lose the link for the rest.
	const holds = useHeldEach(
		BoardKind.contract,
		rows.map((row) => ({ workspace: row.from ?? workspace, thing: row.thing })),
		["cards", "statuses"] as const,
	);
	const links = useLinks();
	const at = holds.findIndex(
		(held) =>
			held.kind === "ready" && held.held.data.cards.some((card) => card.session === session && !card.archived),
	);
	const board = rows[at];
	const held = holds[at];
	if (board === undefined || held === undefined || held.kind !== "ready") return null;
	const { cards, statuses } = held.held.data;
	const card = cards.find((each) => each.session === session && !each.archived);
	if (card === undefined) return null;
	const line = lineOf(card, cards, statuses, now, t) ?? {
		tone: "neutral" as const,
		text: statuses.find((status) => status.id === card.status)?.name ?? "",
	};
	const about = `#${card.number} ${card.title} · ${board.name}: ${line.text}`;
	const href = links.href(
		{ kind: "thing", workspace: board.from ?? workspace, thing: board.thing as never },
		{ kind: "view", view: BoardView, piece: ["card", card.id] },
	);
	return (
		<a
			aria-label={about}
			className={styles.cardContext}
			data-kanban-board={board.thing}
			data-kanban-session-card={card.id}
			href={href}
			title={about}
		>
			<StateLine line={line} />
		</a>
	);
}
