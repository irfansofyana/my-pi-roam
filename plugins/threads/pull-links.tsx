// A session's pull requests at its row's end: one per PR, numbered and with its state, each a link to GitHub. While
// the page shows them it asks the server to read those that are due again (`SessionPulls.refresh`), which reads
// `gh pr view` on the machine the session worked on.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import { type Pull, type PullState, SessionPulls } from "./contract.ts";
import { messages } from "./messages.ts";
import { dueAt } from "./pulls.ts";
import styles from "./threads.module.css";

const READ = ["pulls"] as const;
const NONE: readonly Pull[] = [];
const MINUTE = 60_000;

const PULL_LABELS: Readonly<Record<PullState, "pullOpen" | "pullDraft" | "pullMerged" | "pullClosed">> = {
	open: "pullOpen",
	draft: "pullDraft",
	merged: "pullMerged",
	closed: "pullClosed",
};

/** A session's pull requests, read live; refresh the due ones while they show. */
export function usePulls(session: SessionId): readonly Pull[] {
	const hold = useHeld(SessionPulls, { session }, READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const pulls = held?.data.pulls.rows ?? NONE;
	const { overlap } = useAction(held);
	useEffect(() => {
		const next = Math.min(...pulls.map((pull) => dueAt(pull)));
		if (held === undefined || next === Number.POSITIVE_INFINITY) return;
		const look = () => {
			if (document.visibilityState === "visible" && next <= Date.now())
				void overlap((ctx) => held.plain.refresh({}, ctx));
		};
		look();
		const timer = setInterval(look, MINUTE);
		document.addEventListener("visibilitychange", look);
		return () => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", look);
		};
	}, [held, overlap, pulls]);
	return pulls;
}

/** The session's pull requests: each `#<number>` and its state, linking to GitHub; nothing while there are none. */
export function PullLinks({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const pulls = usePulls(session);
	if (pulls.length === 0) return null;
	return (
		<span className={styles.pulls} data-threads-pulls={session}>
			{pulls.map((pull) => (
				<a
					className={styles.pullLink}
					data-pull-state={pull.state}
					href={pull.url}
					key={pull.url}
					rel="noreferrer"
					title={pull.title === "" ? pull.repo : `${pull.title} (${pull.state})`}
				>
					<span className={styles.pullNumber}>#{pull.number}</span>
					<span className={styles.pullState}>{t(PULL_LABELS[pull.state])}</span>
				</a>
			))}
		</span>
	);
}
