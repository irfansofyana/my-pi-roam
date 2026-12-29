// The Projects tab's Recents: the chats that live in no project (right below the rail's root), under a heading that
// folds. The coding app's tree draws them loose above the projects; `withoutChats` gives the tree a model that leaves
// them out, so each shows once. Its rows are the coding app's own (`RailRowView`), as everywhere in the rail.

import { Button, SideNavigation } from "@earendil-works/elanor-react";
import { KeyboardArrowDownIcon, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { useId, useState } from "react";
import { PinMark } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./threads.module.css";
import { Folds } from "./threads.tsx";

/** The coding app's own tree section, by name: its declaration is the coding plugin's. */
export const PLACES_SECTION = "pi.coding.places";

/** How many chats show before "Show more": the projects below stay in reach. */
const SHOWN = 5;

/** Whether `model`'s rail starts at Pi itself: only there is a session at the root one in no project. */
const startsAtPi = (model: RailModel): boolean => model.rootPath.length === 1;

/** `model` for the tree while Recents draws the root's own sessions: the same, but for those. */
export function withoutChats(model: RailModel): RailModel {
	if (!startsAtPi(model)) return model;
	return {
		...model,
		level: (held) => {
			const level = model.level(held);
			return level.workspace === model.root ? { ...level, sessions: [] } : level;
		},
	};
}

/** The Pinned section shows these already. */
const isPinned = (row: RailRow): boolean =>
	row.kind === "workspace" && row.presence.kind === "present" && row.presence.marks[PinMark.name] === true;

/** The chats in no project, the newest activity first; nothing while there are none. */
export function Recents({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const { root, rootPath } = model;
	const id = useId();
	const [chosen, setChosen] = usePageSlot(Folds, `${root} recents`);
	const [all, setAll] = useState(false);
	const open = chosen ?? true;
	const answer = model.source.useLevel(root, rootPath);
	if (!startsAtPi(model) || answer.kind !== "ready") return null;
	const chats = model.level(answer.value).sessions.filter((row) => !isPinned(row));
	if (chats.length === 0) return null;
	const rows = all ? chats : chats.slice(0, SHOWN);
	return (
		<div className={`${styles.threads} ${styles.recents}`} data-threads-recents="">
			<SideNavigation.Root aria-labelledby={id} className={styles.groupRoot}>
				<SideNavigation.Group aria-labelledby={id} className={styles.group} role="group">
					<SideNavigation.GroupLabel className={styles.groupLabel} id={id}>
						<button aria-expanded={open} className={styles.fold} onClick={() => setChosen(!open)} type="button">
							<KeyboardArrowDownIcon className={styles.chevron} />
							<span className={styles.groupName}>{t("recents")}</span>
							<span className={styles.count}>{chats.length}</span>
						</button>
					</SideNavigation.GroupLabel>
					{open ? (
						<SideNavigation.List className={styles.groupList}>
							{rows.map((row) => (
								<SideNavigation.Item data-threads-recent={row.workspace} key={row.workspace}>
									<RailRowView model={model} row={row} />
								</SideNavigation.Item>
							))}
						</SideNavigation.List>
					) : null}
					{open && chats.length > SHOWN ? (
						<Button className={styles.more} hierarchy="tertiary" onClick={() => setAll(!all)}>
							{all ? t("showFewer") : t("showMore", chats.length - SHOWN)}
						</Button>
					) : null}
				</SideNavigation.Group>
			</SideNavigation.Root>
		</div>
	);
}
