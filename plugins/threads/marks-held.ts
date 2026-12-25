// The person's marks, held by the rail for its row menu items too: a menu item runs outside React with no way to hold
// an object, and the rail is mounted whenever one of its rows' menus is open.

import { MyMarks } from "@earendil-works/pi-roam/v1";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import type { SetMark } from "./filing.ts";

/** The marks' hold reads nothing: `set` is all it is held for. */
const NO_READ = [] as const;

let held: SetMark | undefined;

/** Holds the person's marks for `heldMarks` while the calling component is mounted. */
export function useMarksForMenus(): void {
	const hold = useHeld(MyMarks, {}, NO_READ);
	const marks = hold.kind === "ready" ? hold.held : undefined;
	useEffect(() => {
		if (marks === undefined) return;
		const set: SetMark = (args, ctx) => marks.plain.set(args, ctx);
		held = set;
		return () => {
			if (held === set) held = undefined;
		};
	}, [marks]);
}

/** The held marks' `set`; throws if the rail's holder is not mounted. */
export function heldMarks(): SetMark {
	if (held === undefined) throw new Error("threads: the person's marks aren't held");
	return held;
}
