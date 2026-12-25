// The session whose snooze time is being asked: a row's menu item runs outside React and can't open a sheet itself,
// so it says so here and the rail, always mounted, shows the sheet.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useSyncExternalStore } from "react";

/** The session the snooze sheet is asking about. */
export type Asking = {
	readonly session: WorkspaceId;
	readonly name: string;
	/** Whether it had already failed when snoozed: a failure it already has doesn't wake it. */
	readonly failed: boolean;
};

let asking: Asking | undefined;
const readers = new Set<() => void>();

/** Ask for `next`'s snooze time (none: close the sheet). */
export function ask(next: Asking | undefined): void {
	asking = next;
	for (const changed of readers) changed();
}

/** The session being asked about now, if any. */
export function currentAsking(): Asking | undefined {
	return asking;
}

function subscribe(changed: () => void): () => void {
	readers.add(changed);
	return () => {
		readers.delete(changed);
	};
}

/** The session being asked about now, as a hook (the rail shows its sheet while one is). */
export function useAsking(): Asking | undefined {
	return useSyncExternalStore(subscribe, () => asking);
}

const MENUS = "[role=menu], [role=dialog]";
/** How long to wait for a menu to leave before asking anyway. */
const PATIENCE = 1500;

/**
 * Asks once the menu the item was in has closed. The page's open sheets are one stack, and on a phone a row's menu is
 * a sheet: one opened over it would close with it. The drawer behind it is a dialog too, so one fewer is what counts.
 */
export function askAfterMenu(next: Asking): void {
	const shown = document.querySelectorAll(MENUS).length;
	const since = performance.now();
	const look = () => {
		if (document.querySelectorAll(MENUS).length < shown || performance.now() - since > PATIENCE) ask(next);
		else setTimeout(look, 16);
	};
	setTimeout(look, 0);
}
