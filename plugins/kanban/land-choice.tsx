// How a person lands one card: commit to the base (and push it), or open a pull request. Starts at the board's own
// setting, so what the button does is on the page before it is pressed, in the review's form and the card's panel alike.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./board.module.css";
import { type BoardId, BoardKind, type Publish } from "./contract.ts";
import { messages } from "./messages.ts";

/** What landing will do: `publish`, undefined while only the board knows (its settings can't be read by everyone). */
export type LandingChoice = {
	readonly publish: Publish | undefined;
	readonly pick: (publish: Publish) => void;
};

/** The choice for one card of `board`, starting at the board's setting. */
export function useLandingChoice(workspace: WorkspaceId, board: BoardId): LandingChoice {
	const hold = useThing(BoardKind, workspace, board, ["config"]);
	const [picked, pick] = useState<Publish | undefined>(undefined);
	const set =
		hold.kind === "ready" && hold.held.can.settings !== undefined ? hold.held.data.config.publish : undefined;
	return { publish: picked ?? set, pick };
}

/** The choice drawn as a field. */
export function LandingField({ choice, disabled }: { readonly choice: LandingChoice; readonly disabled: boolean }) {
	const { t } = useMessages(messages);
	return (
		<label className={styles.field}>
			<span>{t("landHow")}</span>
			<select
				data-kanban-land-how=""
				disabled={disabled}
				onChange={(event) => choice.pick(event.target.value as Publish)}
				value={choice.publish ?? ""}
			>
				{choice.publish === undefined ? <option value="">{t("landAsBoard")}</option> : null}
				<option value="pr">{t("landPr")}</option>
				<option value="local">{t("landLocal")}</option>
				<option value="push">{t("landPush")}</option>
			</select>
		</label>
	);
}
