// A Mermaid diagram drawn by Elanor's `Diagram` (the page's Pele engine: the same one Markdown code fences use), with
// its drawn SVG and its resolved Pele palette read back out of the DOM for copy and download.

import { Diagram } from "@earendil-works/elanor-markdown/react";
import { useEffect, useRef } from "react";

/** What the page shows of a drawing: the SVG as Pele wrote it, `Diagram`'s state, and the Pele variables it is drawn with. */
export type Drawn = {
	readonly svg: string | undefined;
	readonly state: string | undefined;
	readonly palette: string | undefined;
};

/** The Pele variables the drawing reads, gathered from its figure so an exported SVG keeps the theme it was drawn in. */
const PELE_VARS = [
	"--pele-bg",
	"--pele-fg",
	"--pele-fg-on-light",
	"--pele-fg-on-dark",
	"--pele-muted",
	"--pele-line",
	"--pele-surface",
	"--pele-surface-alt",
	"--pele-border",
	"--pele-accent",
	"--pele-critical",
	"--pele-error",
	"--pele-series-1",
	"--pele-series-2",
	"--pele-series-3",
	"--pele-series-4",
	"--pele-series-5",
	"--pele-series-6",
	"--pele-series-7",
	"--pele-series-8",
] as const;

/** Draws `source` as a Mermaid diagram; `onDrawn` hears when the drawing (or its fallback) changes. */
export function MermaidDiagram({
	source,
	label,
	onDrawn,
}: {
	readonly source: string;
	readonly label: string;
	readonly onDrawn?: (drawn: Drawn) => void;
}) {
	const box = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const host = box.current;
		if (host === null) return;
		const read = () => {
			const svg = host.querySelector("svg");
			const state = host.querySelector<HTMLElement>("[data-state]")?.dataset.state;
			onDrawn?.({
				svg: svg === null ? undefined : svg.outerHTML,
				state,
				palette: paletteOf(host.querySelector("figure")),
			});
		};
		read();
		const watch = new MutationObserver(read);
		watch.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-state"] });
		return () => watch.disconnect();
	}, [onDrawn]);
	return (
		<div ref={box} data-mermaid-drawn="" style={{ display: "contents" }}>
			<Diagram source={source} label={label} />
		</div>
	);
}

/** The resolved Pele variables a figure is drawn with, as `name:value;…` (none without a drawn figure). */
function paletteOf(figure: Element | null): string | undefined {
	if (figure === null) return undefined;
	const style = getComputedStyle(figure);
	const parts: string[] = [];
	for (const name of PELE_VARS) {
		const value = style.getPropertyValue(name).trim();
		if (value !== "") parts.push(`${name}:${value}`);
	}
	return parts.length === 0 ? undefined : parts.join(";");
}
