// Which of a page's revisions go once it has too many. Dropping the oldest each time would let a run of small agent
// edits push out what a person wrote before it, so the first revision and the newest few stay, and what goes is a step
// inside a run: one whose author's next save followed it, the closest in time to its neighbours.

import type { Static } from "@earendil-works/pi-roam/v1";
import type { RevisionRow } from "./contract.ts";

/** How many of the newest revisions are never dropped: an agent's `expectedVersion` is one of them. */
const RECENT = 5;

/** The versions to drop of `rows` (the newest first) so that `max` are left; `pinned`, the one a link shows, stays. */
export function thinned(rows: readonly Static<typeof RevisionRow>[], max: number, pinned?: number): number[] {
	const left = [...rows];
	const dropped: number[] = [];
	while (left.length > max) {
		let best: { readonly at: number; readonly inRun: boolean; readonly gap: number } | undefined;
		for (let at = RECENT; at < left.length - 1; at += 1) {
			if (left[at]!.version === pinned) continue;
			const next = left[at - 1]!;
			const inRun = next.author === left[at]!.author;
			const gap = next.writtenAt - left[at + 1]!.writtenAt;
			// The oldest wins a tie: later steps are the ones a person goes back to.
			if (best === undefined || (inRun !== best.inRun ? inRun : gap <= best.gap)) best = { at, inRun, gap };
		}
		const [gone] = left.splice(best?.at ?? left.length - 1, 1);
		dropped.push(gone!.version);
	}
	return dropped;
}
