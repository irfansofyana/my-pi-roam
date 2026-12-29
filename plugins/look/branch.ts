// The git branch of the folder that a conversation works in.
//
// It comes from the review object of the vcs plugin, the same call as the Changes pane makes. Nothing polls: the branch
// is read when the message box comes, at each end of the agent's turn, and when a person comes back to the page (after a
// `git switch` in a terminal, for example). Without the vcs plugin, or outside a repository, there is no branch.

import { type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { Vcs } from "@earendil-works/pi-roam/v1/vcs";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useEffectEvent, useState } from "react";

const NO_READ = [] as const;
const CONVERSATIONS = ["conversations"] as const;

export function useBranch(session: SessionId, conversation: ConversationKey, at: Location): string | undefined {
	const hold = useHeld(Vcs, { session }, NO_READ);
	const review = hold.kind === "ready" ? hold.held.plain : undefined;
	const agent = useSessionAgent(session, CONVERSATIONS);
	const runs = agent.kind === "ready" ? agent.held.data.conversations.rows : undefined;
	const busy = runs?.find((row) => row.conversation === conversation)?.run.kind === "busy";
	const { overlap } = useAction();
	const { machine, folder } = at;
	const place = `${machine}\n${folder}`;
	const [found, setFound] = useState<{ readonly place: string; readonly branch: string | undefined }>();
	const read = useEffectEvent(async (signal: AbortSignal) => {
		if (review === undefined) return;
		const answer = await overlap((ctx) => review.stack({ at: { machine, folder } }, withAbortSignal(signal, ctx)));
		if (signal.aborted || answer.kind !== "done") return;
		setFound({ place, branch: answer.value.kind === "repository" ? answer.value.stack.branch : undefined });
	});
	const known = review !== undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `place` and the start and end of a run ask again.
	useEffect(() => {
		if (!known) return;
		const closed = new AbortController();
		// While a run goes on, what was read before it stays.
		if (!busy || found?.place !== place) void read(closed.signal);
		const back = () => {
			if (document.visibilityState === "visible") void read(closed.signal);
		};
		document.addEventListener("visibilitychange", back);
		return () => {
			document.removeEventListener("visibilitychange", back);
			closed.abort();
		};
	}, [known, busy, place]);
	return found?.place === place && found.branch !== "" ? found.branch : undefined;
}
