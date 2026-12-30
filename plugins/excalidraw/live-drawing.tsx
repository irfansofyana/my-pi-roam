// The drawing the agent is writing now, above the message box: a composer part that follows the conversation's
// unfinished answer (`pi.live`) and shows each drawing call in it from its first characters on. A call's card is only
// drawn once its answer is whole; the card then takes the running drawing over (`LIVE`).

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { createPortal, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DRAW_TOOL } from "./contract.ts";
import styles from "./excalidraw.module.css";
import { messages } from "./messages.ts";
import { LIVE, Stage } from "./stage.ts";
import { StageBar } from "./stage-bar.tsx";
import { type SessionDrawings, useDrawings } from "./use-drawings.ts";

/** What is followed of the conversation. */
const VIEW_READ = ["view"] as const;

/** How long a written call's drawing waits for its card before it goes (a stopped run has none). */
const CARD_MS = 3_000;

/** A drawing call in the unfinished answer: its id and its elements so far. */
export type WrittenCall = { readonly call: string; readonly elements: string };

/** The drawing calls in the unfinished answer of conversation view `view`. */
export function writtenCalls(view: unknown): readonly WrittenCall[] {
	const { docs } = (view ?? {}) as { readonly docs?: Readonly<Record<string, unknown>> };
	const live = docs?.["pi.live"] as
		| { readonly generation?: { readonly message?: { readonly content?: readonly unknown[] } } }
		| undefined;
	return (live?.generation?.message?.content ?? []).flatMap((part) => {
		const {
			type,
			id,
			name,
			arguments: args,
		} = part as {
			readonly type?: unknown;
			readonly id?: unknown;
			readonly name?: unknown;
			readonly arguments?: { readonly elements?: unknown };
		};
		if (type !== "toolCall" || name !== DRAW_TOOL || typeof id !== "string") return [];
		return [{ call: id, elements: typeof args?.elements === "string" ? args.elements : "" }];
	});
}

/** The composer part: only inside a session's conversation. */
export function LiveDrawingSlot({ where: { session, conversation } }: ComposerButtonProps) {
	if (session === undefined || conversation === undefined) return null;
	return <LiveDrawings key={`${session}/${conversation}`} session={session} conversation={conversation} />;
}

/** The conversation's drawings being written, in its dock. */
function LiveDrawings({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const feed = useHeld(AgentConversation, { session, conversation }, VIEW_READ);
	const written = feed.kind === "ready" ? writtenCalls(feed.held.data.view) : [];
	const drawings = useDrawings(session);
	const marker = useRef<HTMLSpanElement>(null);
	const [dock, setDock] = useState<HTMLElement>();
	useLayoutEffect(() => {
		const foot = marker.current?.closest("[data-main-foot]");
		if (foot === null || foot === undefined) return;
		const host = document.createElement("div");
		host.className = styles.live ?? "";
		foot.prepend(host);
		setDock(host);
		return () => host.remove();
	}, []);
	// The calls of the answer now, and those before it whose card hasn't come yet.
	const [shown, setShown] = useState<readonly WrittenCall[]>([]);
	const calls = [...shown.filter((one) => !written.some(({ call }) => call === one.call)), ...written];
	const ids = calls.map(({ call }) => call).join(" ");
	if (ids !== shown.map(({ call }) => call).join(" ")) setShown(calls);
	const gone = (call: string) => setShown((before) => before.filter((one) => one.call !== call));
	return (
		<>
			<span ref={marker} hidden />
			{dock === undefined
				? null
				: createPortal(
						calls.map((one, index) => (
							<LiveDrawing
								key={one.call}
								written={one}
								writing={written.includes(one)}
								last={index === calls.length - 1}
								drawings={drawings}
								onGone={() => gone(one.call)}
							/>
						)),
						dock,
					)}
		</>
	);
}

/** One drawing being written, until its card has it. */
function LiveDrawing({
	written,
	writing,
	last,
	drawings,
	onGone,
}: {
	readonly written: WrittenCall;
	/** Whether the answer it is in is still being written. */
	readonly writing: boolean;
	/** Only the newest shows; the others keep running until their cards take them. */
	readonly last: boolean;
	readonly drawings: SessionDrawings;
	readonly onGone: () => void;
}) {
	const { t } = useMessages(messages);
	const { call, elements } = written;
	const slot = useRef<HTMLDivElement>(null);
	const [stage, setStage] = useState<Stage>();
	const title = t("drawing");
	useLayoutEffect(() => {
		const made = new Stage(title);
		LIVE.set(call, made);
		made.place(slot.current!);
		setStage(made);
		return () => {
			if (LIVE.get(call) !== made) return;
			LIVE.delete(call);
			made.end();
		};
	}, [call, title]);
	useEffect(() => stage?.draw(elements, false), [stage, elements]);
	// Its card has taken it, or none comes.
	useEffect(() => {
		if (writing) return;
		const started = Date.now();
		const timer = setInterval(() => {
			if (!LIVE.has(call) || Date.now() - started > CARD_MS) onGone();
		}, 50);
		return () => clearInterval(timer);
	}, [writing, call, onGone]);
	return (
		<div className={styles.slot} hidden={!last} ref={slot} data-excalidraw-live="">
			{stage === undefined ? null : <StageBar stage={stage} drawings={drawings} />}
		</div>
	);
}
