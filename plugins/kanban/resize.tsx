// A border a person drags to size what is beside it: the open card's panel and the changes' file list. The width is
// kept per person on this device, set once a drag ends; a double press goes back to the stylesheet's own.

import { nullable, num } from "@earendil-works/pi-roam/v1";
import { type PageSlot, plugin, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, type RefObject, useLayoutEffect, useState } from "react";
import styles from "./board.module.css";

const kanbanWeb = plugin("kanban");
const kept = { initial: null, stored: { version: 1, schema: nullable(num()) } } as const;

/** The open card's panel. */
export const PanelWidth = kanbanWeb.pageSlot<number | null>("panel-width", kept);
/** The list of files beside the changes. */
export const FilesWidth = kanbanWeb.pageSlot<number | null>("files-width", kept);

/** How far an arrow key moves the border (px). */
const KEY_STEP = 24;

/** A width in `slot`: `style` for the element `sized`, whose stylesheet reads and clamps `--kanban-width`. */
export function useWidth(slot: PageSlot<number | null>, sized: RefObject<HTMLElement | null>) {
	const [width, keep] = usePageSlot(slot);
	const [dragged, setDragged] = useState<number | undefined>(undefined);
	const [measured, setMeasured] = useState(0);
	useLayoutEffect(() => {
		// What was laid out, the stylesheet's limits applied.
		if (sized.current !== null) setMeasured(Math.round(sized.current.getBoundingClientRect().width));
	});
	const shown = dragged ?? width;
	return {
		style: shown === null ? undefined : ({ "--kanban-width": `${shown}px` } as CSSProperties),
		measured,
		keep,
		setDragged,
		sized,
	};
}

/** The border itself, at the `edge` of the element it sizes. */
export function Splitter({
	of,
	edge,
	label,
}: {
	readonly of: ReturnType<typeof useWidth>;
	readonly edge: "start" | "end";
	readonly label: string;
}) {
	const { keep, measured, setDragged, sized } = of;
	/** Which way the element grows, in px of the pointer. */
	const grows = () => {
		const rtl = sized.current !== null && getComputedStyle(sized.current).direction === "rtl";
		return (edge === "end") === rtl ? -1 : 1;
	};
	return (
		// biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a splitter; <hr> takes no focus.
		<div
			aria-label={label}
			aria-orientation="vertical"
			aria-valuemin={0}
			aria-valuenow={measured}
			className={styles.splitter}
			data-edge={edge}
			data-kanban-splitter=""
			onDoubleClick={() => keep(null)}
			onKeyDown={(event) => {
				const step = { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP }[event.key];
				if (step === undefined || sized.current === null) return;
				event.preventDefault();
				keep(Math.max(0, Math.round(sized.current.getBoundingClientRect().width + step * grows())));
			}}
			onPointerDown={(event) => {
				const element = sized.current;
				if (event.button !== 0 || element === null) return;
				event.preventDefault();
				const handle = event.currentTarget;
				handle.setPointerCapture(event.pointerId);
				const from = event.clientX;
				const start = element.getBoundingClientRect().width;
				const way = grows();
				const at = (now: globalThis.PointerEvent) => Math.max(0, Math.round(start + (now.clientX - from) * way));
				const move = (moved: globalThis.PointerEvent) => setDragged(at(moved));
				const end = (ended: globalThis.PointerEvent) => {
					handle.removeEventListener("pointermove", move);
					handle.removeEventListener("pointerup", end);
					handle.removeEventListener("pointercancel", end);
					// A press that moved nothing keeps the width as it was, so the second of two can reset it.
					if (ended.clientX !== from) keep(at(ended));
					setDragged(undefined);
				};
				handle.addEventListener("pointermove", move);
				handle.addEventListener("pointerup", end);
				handle.addEventListener("pointercancel", end);
			}}
			role="separator"
			tabIndex={0}
		/>
	);
}
