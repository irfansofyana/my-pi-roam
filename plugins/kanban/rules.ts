// Pure rules shared by the Kanban plugin's server, worker and page: reading a card's stage, finding unfinished
// blockers, detecting dependency cycles and normalising labels.

import type { Card, Stage, Status } from "./contract.ts";

/** How long a working card may go without a progress line before a person is told it has gone quiet. */
export const QUIET_MS = 15 * 60_000;

/** The stage of column `id`, or `undefined` when the board has no such column. */
export function stageOf(statuses: readonly Status[], id: string): Stage | undefined {
	return statuses.find((status) => status.id === id)?.stage;
}

/** Whether a card's column is in the Done stage. */
export function isDone(card: Card, statuses: readonly Status[]): boolean {
	return stageOf(statuses, card.status) === "done";
}

/** The cards that block `card` and are not Done yet. */
export function unfinishedBlockers(card: Card, cards: readonly Card[], statuses: readonly Status[]): Card[] {
	return card.blockedBy
		.map((id) => cards.find((each) => each.id === id))
		.filter((each): each is Card => each !== undefined && !isDone(each, statuses));
}

/** Whether the dependency graph `deps` contains a cycle. */
export function hasCycle(deps: ReadonlyMap<string, readonly string[]>): boolean {
	const visiting = new Set<string>();
	const done = new Set<string>();
	const visit = (id: string): boolean => {
		if (visiting.has(id)) return true;
		if (done.has(id)) return false;
		visiting.add(id);
		for (const next of deps.get(id) ?? []) if (visit(next)) return true;
		visiting.delete(id);
		done.add(id);
		return false;
	};
	for (const id of deps.keys()) if (visit(id)) return true;
	return false;
}

/** Dependency graph of `cards`, with `override` replacing one card's blockers. */
export function dependencyGraph(
	cards: readonly Card[],
	override?: { readonly card: string; readonly blockedBy: readonly string[] },
): Map<string, readonly string[]> {
	return new Map(cards.map((card) => [card.id, override?.card === card.id ? override.blockedBy : card.blockedBy]));
}

/** Labels trimmed, without blanks or duplicates, keeping the first spelling of each. */
export function cleanLabels(labels: readonly string[] | undefined): string[] {
	if (labels === undefined) return [];
	const seen = new Set<string>();
	const clean: string[] = [];
	for (const raw of labels) {
		const label = raw.trim();
		if (label === "" || seen.has(label)) continue;
		seen.add(label);
		clean.push(label);
	}
	return clean;
}

/** The next order value at the end of column `status` among `cards`, leaving room for inserts later. */
export function orderAtEnd(cards: readonly Card[], status: string): number {
	return (
		cards.filter((card) => card.status === status).reduce((highest, card) => Math.max(highest, card.order), 0) + 1024
	);
}

/** Card number text for a list of cards: `#4, #7`. */
export function cardNumbers(cards: readonly Card[]): string {
	return cards.map((card) => `#${card.number}`).join(", ");
}
