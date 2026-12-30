// The board's name, which opens the other boards: moving between projects' boards takes no page between them.

import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import {
	CheckIcon,
	ExpandMoreIcon,
	LayersIcon,
	Menu,
	useLinks,
	useMessages,
	usePopup,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import styles from "./board.module.css";
import { type BoardId, KanbanApp } from "./contract.ts";
import { IN_CODING } from "./links.ts";
import { messages } from "./messages.ts";
import { type Place, useBoardsOf, usePlaces } from "./places.ts";

/** The board's name as the way to the others. */
export function BoardSwitch({ board, name }: { readonly board: BoardId; readonly name: string }) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={<button className={styles.switch} data-kanban-switch="" title={t("switchBoard")} type="button" />}
			>
				<span data-kanban-title="">{name}</span>
				<ExpandMoreIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup>
						<Boards board={board} />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** Every board the reader can reach, read only while the menu is open. */
function Boards({ board }: { readonly board: BoardId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const places = usePlaces(PI_WORKSPACE);
	const top = places.find((place) => place.top)?.workspace;
	return (
		<>
			{places.map((place) => (
				<PlaceItems board={board} key={place.workspace} place={place} />
			))}
			{top === undefined ? null : (
				<Menu.Item
					data-kanban-switch-all=""
					icon={<LayersIcon />}
					onClick={() => links.open({ kind: "workspace", workspace: top }, { kind: "app", app: KanbanApp })}
				>
					{t("allBoards")}
				</Menu.Item>
			)}
		</>
	);
}

function PlaceItems({ board, place }: { readonly board: BoardId; readonly place: Place }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const where = place.top ? t("global") : place.name;
	return (useBoardsOf(place.workspace) ?? []).map((row) => (
		<Menu.Item
			data-kanban-switch-to={row.thing}
			icon={row.thing === board ? <CheckIcon /> : <ViewColumn2Icon />}
			key={row.thing}
			onClick={() => links.open({ kind: "thing", workspace: place.workspace, thing: row.thing }, IN_CODING)}
		>
			{t("boardOf", where, row.name)}
		</Menu.Item>
	));
}
