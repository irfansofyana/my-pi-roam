// The Kanban tile on Home, beside Coding: the app is one press from the Pi's front page instead of an address to
// remember.

import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { homePath, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useLayoutEffect } from "react";
import { KanbanApp } from "./contract.ts";
import { messages } from "./messages.ts";

/** Three columns of different heights, in the logo's colours. */
const GLYPH: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 0, "coral"],
		[1, 0, "coral"],
		[2, 0, "coral"],
		[3, 0, "coral"],
		[0, 2, "yellow"],
		[1, 2, "yellow"],
		[0, 4, "blue"],
		[1, 4, "blue"],
		[2, 4, "cyan"],
	],
};

/** Home's tile: drawn only while the person is present at this Pi. */
export function KanbanTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const here = useWorkspace(PI_WORKSPACE, ["info"]).kind === "ready";
	const title = t("todo");
	useLayoutEffect(() => {
		onTile(here ? { title, glyph: GLYPH, path: homePath([], KanbanApp) } : null);
	}, [onTile, here, title]);
	return null;
}
