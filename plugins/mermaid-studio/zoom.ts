// Moving about a drawing: zoom by the buttons, the keys, or Ctrl/⌘ and the wheel (a trackpad's pinch) at the pointer; drag
// it by the mouse; fit it whole. The drawing is laid out for the canvas's own width at every zoom, so zooming never
// lays it out anew: it is only drawn larger, in a box of the size it then has, which the canvas scrolls.

import {
	type CSSProperties,
	type KeyboardEvent,
	type PointerEvent,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

const MIN = 0.1;
const MAX = 8;
/** One press of − or +. */
const STEP = 1.25;
/** How far the pointer goes before a press is a drag, in pixels. */
const SLACK = 3;

const clamp = (zoom: number): number => Math.min(MAX, Math.max(MIN, zoom));

/** The zoom at which a drawing of `width` by `height` shows whole in `room`, never larger than it is. */
export function fitZoom(
	drawing: { readonly width: number; readonly height: number },
	room: { readonly width: number; readonly height: number },
): number {
	if (drawing.width <= 0 || drawing.height <= 0) return 1;
	return clamp(Math.min(1, room.width / drawing.width, room.height / drawing.height));
}

/** Where the drawing lies in its stage, unzoomed, and the width the stage has. */
type Lie = {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
	readonly room: number;
};

/** The room inside the canvas's padding. */
function roomOf(canvas: HTMLElement): { readonly width: number; readonly height: number } {
	const style = getComputedStyle(canvas);
	const inside = (all: number, ...edges: readonly string[]) =>
		Math.max(0, all - edges.reduce((sum, edge) => sum + (Number.parseFloat(edge) || 0), 0));
	return {
		width: inside(canvas.clientWidth, style.paddingLeft, style.paddingRight),
		height: inside(canvas.clientHeight, style.paddingTop, style.paddingBottom),
	};
}

/** Zoom and drag over a canvas; `svg` is the drawing as it is now, measured anew when it changes. */
export function useZoom(svg: string | undefined) {
	const canvas = useRef<HTMLElement>(null);
	/** The canvas on the page now: showing the code alone takes it away, and the next one is another element. */
	const [shown, setShown] = useState<HTMLElement | null>(null);
	const canvasRef = useCallback((element: HTMLElement | null) => {
		canvas.current = element;
		setShown(element);
	}, []);
	const box = useRef<HTMLDivElement>(null);
	const stage = useRef<HTMLDivElement>(null);
	const [zoom, setZoom] = useState(1);
	const [lie, setLie] = useState<Lie | undefined>(undefined);
	/** The zoom asked for last, and the one the page shows: a wheel turns several times before the page draws once. */
	const now = useRef(zoom);
	const drawn = useRef(zoom);
	/** The point that stays where it is through the next zoom: in the drawing, and on the canvas. */
	const held = useRef<{ readonly at: readonly [number, number]; readonly on: readonly [number, number] } | undefined>(
		undefined,
	);

	const measure = useCallback(() => {
		const drawing = stage.current?.querySelector("svg");
		if (canvas.current === null || stage.current === null || drawing === null || drawing === undefined) {
			return setLie(undefined);
		}
		const outer = stage.current.getBoundingClientRect();
		const inner = drawing.getBoundingClientRect();
		// What is on the page is zoomed already.
		const scale = stage.current.offsetWidth === 0 ? 1 : outer.width / stage.current.offsetWidth;
		const next: Lie = {
			x: (inner.left - outer.left) / scale,
			y: (inner.top - outer.top) / scale,
			width: inner.width / scale,
			height: inner.height / scale,
			room: roomOf(canvas.current).width,
		};
		const same = (was: Lie) =>
			(["x", "y", "width", "height", "room"] as const).every((key) => Math.abs(was[key] - next[key]) < 0.5);
		setLie((was) => (was !== undefined && same(was) ? was : next));
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new drawing is measured anew.
	useLayoutEffect(measure, [measure, svg, lie]);
	useEffect(() => {
		if (shown === null) return;
		const watch = new ResizeObserver(measure);
		watch.observe(shown);
		return () => watch.disconnect();
	}, [measure, shown]);

	/** Zooms to `next`, keeping what is at `client` there (left out: the middle of the canvas). */
	const to = useCallback((next: number, client?: readonly [number, number]) => {
		const host = canvas.current;
		now.current = clamp(next);
		setZoom(now.current);
		if (host === null || box.current === null) return;
		const outer = host.getBoundingClientRect();
		const inner = box.current.getBoundingClientRect();
		const [x, y] = client ?? [outer.left + host.clientWidth / 2, outer.top + host.clientHeight / 2];
		held.current = {
			at: [(x - inner.left) / drawn.current, (y - inner.top) / drawn.current],
			on: [x - outer.left, y - outer.top],
		};
	}, []);
	// The scroll follows the zoom just drawn.
	useLayoutEffect(() => {
		drawn.current = zoom;
		const point = held.current;
		held.current = undefined;
		if (point === undefined || canvas.current === null || box.current === null) return;
		const outer = canvas.current.getBoundingClientRect();
		const inner = box.current.getBoundingClientRect();
		canvas.current.scrollLeft += inner.left - outer.left + point.at[0] * zoom - point.on[0];
		canvas.current.scrollTop += inner.top - outer.top + point.at[1] * zoom - point.on[1];
	}, [zoom]);

	const fit = useCallback(() => {
		if (canvas.current !== null && lie !== undefined) to(fitZoom(lie, roomOf(canvas.current)));
	}, [lie, to]);

	useEffect(() => {
		if (shown === null) return;
		// Not `onWheel`: React's can't keep the browser from zooming the whole page.
		const onWheel = (event: WheelEvent) => {
			if (!event.ctrlKey && !event.metaKey) return;
			event.preventDefault();
			const turned = Math.max(-25, Math.min(25, event.deltaY));
			to(now.current * Math.exp(-turned / 100), [event.clientX, event.clientY]);
		};
		shown.addEventListener("wheel", onWheel, { passive: false });
		return () => shown.removeEventListener("wheel", onWheel);
	}, [shown, to]);

	/** Drags by the mouse; a finger scrolls by itself. */
	const onPointerDown = (event: PointerEvent<HTMLElement>) => {
		const host = canvas.current;
		if (host === null || event.pointerType === "touch" || event.button !== 0) return;
		if (event.target instanceof Element && event.target.closest("a, button, input, textarea") !== null) return;
		// The scrollbars are the canvas's too, and drag by themselves.
		const edge = host.getBoundingClientRect();
		if (event.clientX - edge.left > host.clientWidth || event.clientY - edge.top > host.clientHeight) return;
		const from = { x: event.clientX, y: event.clientY, left: host.scrollLeft, top: host.scrollTop };
		let dragging = false;
		const move = (next: globalThis.PointerEvent) => {
			const [dx, dy] = [next.clientX - from.x, next.clientY - from.y];
			if (!dragging && Math.hypot(dx, dy) < SLACK) return;
			dragging = true;
			host.dataset.dragging = "";
			host.scrollLeft = from.left - dx;
			host.scrollTop = from.top - dy;
		};
		const end = () => {
			delete host.dataset.dragging;
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", end);
			window.removeEventListener("pointercancel", end);
		};
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", end);
		window.addEventListener("pointercancel", end);
	};
	const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
		if (event.ctrlKey || event.metaKey || event.altKey || event.target !== event.currentTarget) return;
		if (event.key === "+" || event.key === "=") to(now.current * STEP);
		else if (event.key === "-") to(now.current / STEP);
		else if (event.key === "0") fit();
		else return;
		event.preventDefault();
	};

	const boxStyle: CSSProperties | undefined =
		lie === undefined ? undefined : { inlineSize: lie.width * zoom, blockSize: lie.height * zoom };
	const stageStyle: CSSProperties | undefined =
		lie === undefined
			? undefined
			: {
					position: "absolute",
					insetInlineStart: -lie.x * zoom,
					insetBlockStart: -lie.y * zoom,
					inlineSize: lie.room,
					transform: `scale(${zoom})`,
					transformOrigin: "0 0",
				};
	return {
		zoom,
		fit,
		reset: () => to(1),
		zoomIn: () => to(now.current * STEP),
		zoomOut: () => to(now.current / STEP),
		canvas: { ref: canvasRef, onPointerDown, onKeyDown },
		box: { ref: box, style: boxStyle },
		stage: { ref: stage, style: stageStyle },
	};
}
