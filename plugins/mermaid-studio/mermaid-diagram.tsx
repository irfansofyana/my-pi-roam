// A Mermaid diagram drawn by Elanor's `Diagram` (the page's Pele engine: the same one Markdown code fences use), with
// its drawn SVG read back out of the DOM for copy and download.

import { Diagram } from "@earendil-works/elanor-markdown/react";
import { useEffect, useRef } from "react";

/** What the page shows of a drawing: the drawn SVG as it wrote it, and `Diagram`'s state (`loading`, `drawn`, `source`). */
export type Drawn = { readonly svg: string | undefined; readonly state: string | undefined };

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
			onDrawn?.({ svg: svg === null ? undefined : svg.outerHTML, state });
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
