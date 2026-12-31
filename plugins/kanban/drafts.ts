// What a person is writing on a board and has not sent: a comment, notes on changed lines, a new card. Kept per person
// and device (Pi Roam's stored page slots), so leaving the board, or loading the page again, drops none of it.

import { arr, int, nullable, obj, oneOf, str } from "@earendil-works/pi-roam/v1";
import { plugin, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useCallback } from "react";
import type { Note } from "./changes.tsx";

type CardWords = { readonly comment: string; readonly notes: readonly Note[] };

/** What is written on one card, by board and card; `null` once nothing waits. */
const CardWordsSlot = plugin("kanban").pageSlot<CardWords | null>("card-words", {
	initial: null,
	stored: {
		version: 1,
		schema: nullable(
			obj({
				comment: str(),
				notes: arr(
					obj({
						id: int(),
						path: str(),
						text: str(),
						side: oneOf("old", "new"),
						from: int(),
						line: int(),
					}),
				),
			}),
		),
		evict: "last",
	},
});

/** The new-card form as it is filled in. */
export type NewDraft = {
	readonly title: string;
	readonly description: string;
	readonly labels: string;
	readonly blockedBy: string;
	readonly base: string;
	readonly status: string;
};

/** The new card being written on a board, by board; `null` without one. */
export const NewCardSlot = plugin("kanban").pageSlot<NewDraft | null>("new-card", {
	initial: null,
	stored: {
		version: 1,
		schema: nullable(
			obj({ title: str(), description: str(), labels: str(), blockedBy: str(), base: str(), status: str() }),
		),
		evict: "last",
	},
});

/** The thought being typed into a board's quick field, by board. */
export const CaptureSlot = plugin("kanban").pageSlot<string>("capture", {
	initial: "",
	stored: { version: 1, schema: str(), evict: "last" },
});

const NOTHING: CardWords = { comment: "", notes: [] };

/** The comment and the notes being written on `card`, and their setters; without a card, nothing. */
export function useCardWords(board: string, card: string | undefined) {
	const [kept, set] = usePageSlot(CardWordsSlot, `${board}/${card ?? ""}`);
	const change = useCallback(
		(part: Partial<CardWords>) =>
			set((before) => {
				const next = { ...(before ?? NOTHING), ...part };
				return next.comment === "" && next.notes.length === 0 ? null : next;
			}),
		[set],
	);
	const setComment = useCallback((comment: string) => change({ comment }), [change]);
	const setNotes = useCallback((notes: readonly Note[]) => change({ notes }), [change]);
	return { ...(kept ?? NOTHING), setComment, setNotes };
}
