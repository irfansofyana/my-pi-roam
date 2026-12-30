// Which board "Kanban" means: the one of the project the person is in, else the one they had open last. Pi's page API
// names no current place to a part of the rail, so it is read from the page's own address.

import { nullable, obj, str, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { plugin, usePageSlot, useRolePlaces, useThings } from "@earendil-works/pi-roam/v1/web";
import { useSyncExternalStore } from "react";
import { type BoardId, BoardKind } from "./contract.ts";

/** The board opened last on this device. */
export const LastBoard = plugin("kanban").pageSlot<{ readonly workspace: string; readonly board: string } | null>(
	"last-board",
	{ initial: null, stored: { version: 1, schema: nullable(obj({ workspace: str(), board: str() })) } },
);

/** A place that can hold boards. */
export type Place = { readonly workspace: WorkspaceId; readonly name: string; readonly top: boolean };

/** The places at or below `under` the reader has a role in, Pi itself among them (`top`), whether or not they may make things there. */
export function usePlaces(under: WorkspaceId): readonly Place[] {
	const places = useRolePlaces(under, { containers: true });
	if (places.kind !== "ready") return [];
	const rows = places.rows.map((row) => ({
		workspace: row.workspace,
		name: row.name,
		top: row.path.length === 1 && row.path[0]?.workspace === row.workspace,
	}));
	return rows.sort((a, b) => Number(b.top) - Number(a.top) || a.name.localeCompare(b.name));
}

/** The boards living in `workspace` itself; `undefined` until they are read. A list also carries those from above. */
export function useBoardsOf(workspace: WorkspaceId) {
	const boards = useThings(workspace, { kind: BoardKind });
	return boards.kind === "ready"
		? boards.rows.filter((row) => row.from === null || row.from === workspace)
		: undefined;
}

function subscribe(tell: () => void): () => void {
	// Pi's own page moves through the Navigation API; `popstate` alone says nothing of a pressed link.
	const { navigation } = window as unknown as { readonly navigation?: EventTarget };
	navigation?.addEventListener("currententrychange", tell);
	window.addEventListener("popstate", tell);
	return () => {
		navigation?.removeEventListener("currententrychange", tell);
		window.removeEventListener("popstate", tell);
	};
}
const pathname = () => location.pathname;

/** The project among `places` the address is in (a session, a board or a file of it too), the innermost one. */
export function placeIn(path: string, places: readonly Place[]): Place | undefined {
	for (const id of path.split("/").reverse()) {
		const place = places.find((each) => each.workspace === id && !each.top);
		if (place !== undefined) return place;
	}
	return undefined;
}

/**
 * Where "Kanban" goes from here: `place`, the project the person is in, and `board`, its board. In no project, the board
 * opened last. With several boards in one project, the one opened last among them.
 */
export function useBoardHere(root: WorkspaceId): {
	readonly place: WorkspaceId | undefined;
	readonly board: { readonly workspace: WorkspaceId; readonly board: BoardId; readonly name: string } | undefined;
} {
	const place = placeIn(useSyncExternalStore(subscribe, pathname), usePlaces(root))?.workspace;
	const [last] = usePageSlot(LastBoard);
	const workspace = place ?? (last?.workspace as WorkspaceId | undefined) ?? root;
	const boards = useBoardsOf(workspace) ?? [];
	const found = boards.find((row) => row.thing === last?.board) ?? (place === undefined ? undefined : boards[0]);
	return {
		place,
		board: found === undefined ? undefined : { workspace, board: found.thing as BoardId, name: found.name },
	};
}
