// Counts of a todo list, for the card's heading.

import type { TodoStep } from "./contract.ts";

/** A list's counts: steps completed, blocked, total, and whether any step is in progress. */
export function todoCounts(steps: readonly TodoStep[]): {
	readonly completed: number;
	readonly blocked: number;
	readonly total: number;
	readonly inProgress: boolean;
} {
	let completed = 0;
	let blocked = 0;
	let inProgress = false;
	for (const step of steps) {
		if (step.status === "completed") completed++;
		else if (step.status === "blocked") blocked++;
		else if (step.status === "in_progress") inProgress = true;
	}
	return { completed, blocked, total: steps.length, inProgress };
}

/** The newest input's time in `view` (a person's or an agent's message, not a compaction summary or a reset): the run
 * the conversation is on. `undefined` when the loaded entries have none. */
export function lastInputAt(
	view:
		| {
				readonly entries: readonly {
					readonly kind: string;
					readonly model?: readonly { readonly role?: string; readonly timestamp?: number }[];
				}[];
		  }
		| null
		| undefined,
): number | undefined {
	const entries = view?.entries ?? [];
	for (let index = entries.length - 1; index >= 0; index--) {
		const entry = entries[index]!;
		if (entry.kind === "pi.compaction" || entry.kind === "pi.reset") continue;
		const message = entry.model?.[0];
		if (message?.role !== "user") continue;
		return typeof message.timestamp === "number" ? message.timestamp : undefined;
	}
	return undefined;
}

/** Whether a list was last written before the newest input: an earlier run's list, hidden (Working… while busy, nothing
 * at rest) until `update_todos` sets this run's list. */
export function isStaleList(updatedAt: number, newestInputAt: number | undefined): boolean {
	return newestInputAt !== undefined && updatedAt < newestInputAt;
}
