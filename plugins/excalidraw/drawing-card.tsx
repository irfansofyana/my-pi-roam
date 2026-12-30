// A drawing in its call's place in the chat, and the words for the plugin's tools. The card takes over the drawing the
// person watched being written (`LIVE`); one from before, or on another device, is loaded as it comes near the screen,
// as it was last left.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ToolCall, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import styles from "./excalidraw.module.css";
import { messages } from "./messages.ts";
import { LIVE, Stage, shownWhole } from "./stage.ts";
import { StageBar } from "./stage-bar.tsx";
import { useDrawings } from "./use-drawings.ts";

/** The states of a call that drew nothing. */
const FAILED: readonly ToolCall["status"][] = ["error", "interrupted", "cancelled"];

/** The `excalidraw_create_view` call's card. */
export const DRAW_CARD: ToolCard = {
	describe: () => ({ kind: "tool", verb: messages.message("cardDrew") }),
	running: () => ({ kind: "tool", verb: messages.message("cardDrawing") }),
	summary: (count, place) => ({
		message: messages.message(place === "first" ? "cardDrewFirst" : "cardDrewLater", count),
		count,
	}),
	hasResult: (call) => !FAILED.includes(call.status),
	result: DrawingOfCall,
};

/** The `excalidraw_read_me` call's card. */
export const GUIDE_CARD: ToolCard = {
	describe: () => ({ kind: "tool", verb: messages.message("cardGuide") }),
	running: () => ({ kind: "tool", verb: messages.message("cardGuideRunning") }),
	input: () => null,
};

/** The `excalidraw_edits` call's card. */
export const EDITS_CARD: ToolCard = {
	describe: () => ({ kind: "tool", verb: messages.message("cardEdits") }),
	running: () => ({ kind: "tool", verb: messages.message("cardEditsRunning") }),
	input: () => null,
};

/** How far from the screen a drawing starts loading. */
const NEAR = "600px";

/** The drawing call `call` made. */
function DrawingOfCall({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const drawings = useDrawings(call.session);
	const slot = useRef<HTMLDivElement>(null);
	const [stage, setStage] = useState<Stage>();
	/** Whether the stage came from the live view: it holds the drawing already. */
	const [near, setNear] = useState(() => LIVE.has(call.toolCall));
	const [missing, setMissing] = useState(false);
	const title = t("drawing");
	const written = call.args.kind === "object" ? call.args.value.elements : undefined;
	const elements = typeof written === "string" ? written : undefined;
	const id = (call.details as { readonly id?: unknown } | undefined)?.id;

	useEffect(() => {
		if (near) return;
		const seen = new IntersectionObserver((entries) => entries.some((one) => one.isIntersecting) && setNear(true), {
			rootMargin: NEAR,
		});
		seen.observe(slot.current!);
		return () => seen.disconnect();
	}, [near]);

	// Before the paint: the live drawing goes from its place to this one in one frame.
	useLayoutEffect(() => {
		if (!near) return;
		const live = LIVE.get(call.toolCall);
		LIVE.delete(call.toolCall);
		const made = live ?? new Stage(title);
		made.place(slot.current!);
		if (live !== undefined && elements !== undefined) made.draw(elements, true);
		setStage(made);
		return () => made.end();
	}, [near, call.toolCall, title, elements]);

	const find = useEffectEvent(drawings.find);
	const over = call.status === "done";
	const { state } = drawings;
	useEffect(() => {
		if (stage === undefined || !over || state === "loading") return;
		let current = true;
		const named = typeof id === "string" ? { id } : { call: call.toolCall };
		void find(named)
			.catch(() => null)
			.then((kept) => {
				if (!current) return;
				// A live drawing has its elements: this then only names it.
				const shown = kept === null ? elements : shownWhole(kept.elements);
				if (shown === undefined) {
					setMissing(true);
					return;
				}
				stage.draw(shown, true);
				const drawing = kept?.id ?? named.id;
				if (drawing !== undefined) stage.keptAs(drawing);
			});
		return () => {
			current = false;
		};
	}, [stage, over, state, id, elements, call.toolCall]);

	if (missing) return <p className={styles.missing}>{t("unavailable")}</p>;
	return (
		<div className={styles.slot} ref={slot} data-excalidraw-card="">
			{stage === undefined ? null : <StageBar stage={stage} drawings={drawings} />}
		</div>
	);
}
