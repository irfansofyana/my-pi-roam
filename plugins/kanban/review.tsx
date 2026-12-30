// A board's open reviews, answered where the card is: the request's own registered form, drawn in the card's panel and
// in the app, so one answer counts wherever it is given.

import { Text } from "@earendil-works/elanor-react";
import { useAction, useMessages, useRequest } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useEffect, useState } from "react";
import styles from "./board.module.css";
import type { Card } from "./contract.ts";
import { messages } from "./messages.ts";

/** Whether a comment box beside the review's form asks for changes, so the form itself only lands. */
export const LandOnly = createContext(false);

/** A review row as the board answers it. */
export type ReviewRow = {
	readonly card: string;
	readonly request: string;
	readonly summary: string;
	readonly tests: string;
};

type ReadsReviews = {
	readonly reviews: (args: Record<string, never>, ctx: never) => Promise<readonly ReviewRow[]>;
};

/**
 * The reviews a board waits on; `undefined` until they were read. They are read again whenever the cards in Review
 * change: read once, a review offered or answered while the page is open would never show or go.
 */
export function useReviews(read: ReadsReviews | undefined, waiting: readonly Card[]): readonly ReviewRow[] | undefined {
	const action = useAction();
	const [rows, setRows] = useState<readonly ReviewRow[] | undefined>(undefined);
	const follows = waiting.map((card) => `${card.id}:${card.updatedAt}`).join(" ");
	// biome-ignore lint/correctness/useExhaustiveDependencies: `follows` is what changes the answer, `action` never does.
	useEffect(() => {
		if (read === undefined) return;
		let current = true;
		void (async () => {
			const done = await action.overlap((ctx) => read.reviews({}, ctx as never));
			if (current && done.kind === "done") setRows(done.value);
		})();
		return () => {
			current = false;
		};
	}, [read, follows]);
	return rows;
}

/**
 * One review request drawn by its registered form; `otherwise` while it can't be answered here. An answered one says so
 * until its card moves: landing runs the board's checks first, which may take minutes.
 */
export function ReviewAnswer({
	request,
	otherwise,
	landOnly = false,
}: {
	readonly request: string;
	readonly otherwise: ReactNode;
	readonly landOnly?: boolean;
}) {
	const { t } = useMessages(messages);
	const one = useRequest(request as never);
	if (one.supported && !one.failed && one.shown !== undefined && one.shown.outcome !== null) {
		return <Text className={styles.meta}>{t("reviewAnswered")}</Text>;
	}
	if (!one.supported || one.failed || one.shown === undefined) return otherwise;
	return <LandOnly.Provider value={landOnly}>{one.renderForm()}</LandOnly.Provider>;
}
