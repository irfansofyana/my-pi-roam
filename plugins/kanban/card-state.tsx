// What a card says about itself in one line — on its tile, in its panel and in the app's lists — so the three never
// disagree: a tone (how loud), the words, and whether an agent is on it now.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import styles from "./board.module.css";
import type { Card, Status } from "./contract.ts";
import { messages } from "./messages.ts";
import { cardNumbers, hasStopped, isIdle, isQuiet, stageOf, unfinishedBlockers } from "./rules.ts";

/** How loud a card's line is: a failure, something to look at, work going on, a good end, or nothing to act on. */
export type Tone = "negative" | "warning" | "live" | "positive" | "neutral";

/** A card's line (see the file's comment). */
export type CardLine = { readonly tone: Tone; readonly text: string };

const useTexts = () => useMessages(messages);
type Texts = ReturnType<typeof useTexts>["t"];

/** How long ago `at` was, in a few words. */
export function agoOf(at: number, now: number, t: Texts): string {
	const minutes = Math.floor((now - at) / 60_000);
	if (minutes < 1) return t("agoNow");
	if (minutes < 60) return t("agoMinutes", minutes);
	const hours = Math.floor(minutes / 60);
	return hours < 24 ? t("agoHours", hours) : t("agoDays", Math.floor(hours / 24));
}

/** The one thing worth saying about `card` now, the loudest first; `undefined` for a card just waiting its turn. */
export function lineOf(
	card: Card,
	cards: readonly Card[],
	statuses: readonly Status[],
	now: number,
	t: Texts,
): CardLine | undefined {
	const stage = stageOf(statuses, card.status);
	if (card.archived) return { tone: "neutral", text: t("archived") };
	if (card.problem !== null) {
		return { tone: "negative", text: `${t("whyFailed")}: ${card.problem.trim().split("\n")[0] ?? ""}` };
	}
	const blockers = stage === "done" ? [] : unfinishedBlockers(card, cards, statuses);
	if (blockers.length > 0) return { tone: "warning", text: t("blocked", cardNumbers(blockers)) };
	if (card.turnEnded !== undefined && hasStopped(card, statuses)) {
		const { at, failed } = card.turnEnded;
		return failed === undefined
			? { tone: "warning", text: t("stoppedFor", agoOf(at, now, t)) }
			: { tone: "negative", text: t("stoppedFailed", failed) };
	}
	if (isQuiet(card, statuses, now) && card.progressAt !== null) {
		return { tone: "warning", text: t("quietFor", agoOf(card.progressAt, now, t)) };
	}
	if (card.job !== null) {
		return card.job.kind === "start"
			? { tone: "live", text: t("starting", t(STEP_WORDS[card.job.step] ?? "stepQueued")) }
			: { tone: "live", text: t("finishing") };
	}
	if (card.autoStart) return { tone: "neutral", text: t("queuedHint") };
	if (stage === "review") return { tone: "warning", text: t("waitsForYou") };
	if (isIdle(card, statuses)) return { tone: "neutral", text: t("idle") };
	if (stage === "working" && card.session !== null) {
		return { tone: "live", text: card.progress === "" ? t("working") : card.progress };
	}
	if (stage === "done" && card.progress !== "") {
		const request = requestOf(card);
		if (request === undefined) return { tone: "positive", text: card.progress };
		return { tone: "positive", text: request.merge ? t("mrOpened") : t("prOpened") };
	}
	return undefined;
}

/** The pull request `card` landed as, or on GitLab the merge request (`merge`); undefined for none. */
export function requestOf(card: Card): { readonly url: string; readonly merge: boolean } | undefined {
	const url = /^PR (https?:\/\/\S+)$/.exec(card.progress)?.[1];
	return url === undefined ? undefined : { url, merge: url.includes("/merge_requests/") };
}

/** Each step of a start in the reader's words. */
const STEP_WORDS: Readonly<Record<string, "stepQueued" | "stepWorktree" | "stepSetup" | "stepSession" | "stepAssign">> =
	{
		queued: "stepQueued",
		worktree: "stepWorktree",
		setup: "stepSetup",
		session: "stepSession",
		assigning: "stepAssign",
	};

/** A card's line drawn: a dot in its tone (pulsing while an agent works) and the words. */
export function StateLine({ line }: { readonly line: CardLine }) {
	return (
		<span className={styles.line} data-tone={line.tone}>
			<span aria-hidden="true" className={styles.dot} />
			<span className={styles.lineText}>{line.text}</span>
		</span>
	);
}
