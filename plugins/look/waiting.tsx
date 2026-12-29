// Which requests wait for the person: the dot of a session in the list, and "Needs your input" above a card.
//
// Pi Roam gives a row of the list no way to know it: a session with an open question only "works" or is idle. So a
// component that lives as long as the page follows the inbox of the person, which says each open request and its session.
// The inbox tells of each change, so nothing polls. The dots come from a stylesheet with one rule for each session.

import { type RequestId, RequestInbox, type SessionId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useLayoutEffect, useSyncExternalStore } from "react";
import { messages } from "./messages.ts";

type Waiting = { readonly requests: ReadonlySet<RequestId>; readonly sessions: ReadonlySet<SessionId> };
const NONE: Waiting = { requests: new Set(), sessions: new Set() };

const store = { now: NONE, listeners: new Set<() => void>() };
function publish(next: Waiting): void {
	store.now = next;
	for (const listener of store.listeners) listener();
}
function useWaiting(): Waiting {
	return useSyncExternalStore(
		(listener) => {
			store.listeners.add(listener);
			return () => store.listeners.delete(listener);
		},
		() => store.now,
	);
}

/** Whether `request` waits for the person at this page. */
export function useNeedsMe(request: RequestId | undefined): boolean {
	const { requests } = useWaiting();
	return request !== undefined && requests.has(request);
}

/** Whether `session` waits for the person at this page. */
export function useSessionNeedsMe(session: SessionId | undefined): boolean {
	const { sessions } = useWaiting();
	return session !== undefined && sessions.has(session);
}

const REVISION = ["revision"] as const;
const PAGE = 25;

/** Follows the inbox, and draws the dots. */
export function FollowInbox() {
	const me = useMe();
	const hold = useHeld(RequestInbox, me?.kind === "person" ? {} : undefined, REVISION);
	const inbox = hold.kind === "ready" ? hold.held : undefined;
	const revision = inbox?.data.revision;
	const { overlap } = useAction(inbox);
	const read = useEffectEvent(async (dropped: () => boolean) => {
		if (inbox === undefined) return publish(NONE);
		const answer = await overlap((ctx) => inbox.plain.actionablePage({ limit: PAGE }, ctx));
		if (dropped() || answer.kind !== "done") return;
		const { rows } = answer.value;
		publish({
			requests: new Set(rows.map(({ request }) => request)),
			sessions: new Set(rows.flatMap(({ conversation }) => conversation?.session ?? [])),
		});
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision of the inbox asks again.
	useEffect(() => {
		let gone = false;
		void read(() => gone);
		return () => {
			gone = true;
		};
	}, [inbox, revision]);
	useDots(useWaiting().sessions);
	return null;
}

/** One rule for each session that waits: the dot at the end of its row, with words for a screen reader. */
function useDots(sessions: ReadonlySet<SessionId>): void {
	const { t } = useMessages(messages);
	const words = t("needsInput");
	useLayoutEffect(() => {
		if (sessions.size === 0) return;
		const rows = [...sessions]
			.map((session) => JSON.stringify(session))
			.map((id) => `[data-coding-item=${id}], [data-coding-pinned-item=${id}], [data-threads-recent=${id}]`);
		const row = `:root:root:root:root :is([data-coding-rail], [data-threads-tree]) :is(${rows.join(", ")}) > :first-child`;
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(`${row} { --look-waits: "" / ${JSON.stringify(words)}; }
			${row} [data-session-mark] { visibility: hidden; }
			@media (width < 48rem) { ${row} [data-coding-session-time] { visibility: hidden; } }`);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		return () => {
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((it) => it !== sheet);
		};
	}, [sessions, words]);
}
