// A drawn chart as a page of its own, for a built-in HTML widget: the SVG as the card drew it, scaled to the frame (up a little at most: its words grow with it),
// with its legend and its values as a table. No script and nothing from outside, so it opens anywhere.

import { CHART_COLORS } from "./chart-colors.ts";
import type { Chart } from "./contract.ts";
import { withUnit } from "./scale.ts";

/** Text as HTML shows it: a label is the agent's words, never markup. */
export function escaped(text: string): string {
	return text.replace(/[&<>"']/g, (each) => `&#${each.charCodeAt(0)};`);
}

/** The widget's HTML for `chart`, `svg` being its drawing's markup, `width` wide. */
export function chartWidget(chart: Chart, svg: string, width: number): string {
	const { title, unit, labels, series } = chart;
	const legend =
		series.length < 2
			? ""
			: `<p class="legend">${series
					.map(
						({ name }, at) =>
							`<span><i style="background:var(--genui-series-${at + 1})"></i>${escaped(name)}</span>`,
					)
					.join("")}</p>`;
	const head = series.map(({ name }) => `<th scope="col">${escaped(name)}</th>`).join("");
	const rows = labels.map((label, row) => {
		const cells = series.map(({ values }) => {
			const value = values[row];
			return `<td>${value === null || value === undefined ? "–" : escaped(withUnit(value, unit))}</td>`;
		});
		return `<tr><th scope="row">${escaped(label)}</th>${cells.join("")}</tr>`;
	});
	return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escaped(title)}</title>
<style>
html { color-scheme: light dark; ${Object.entries(CHART_COLORS)
		.map(([name, value]) => `${name}: ${value};`)
		.join(" ")} }
body { margin: 0; padding: 20px; background: var(--genui-surface); color: var(--genui-text); font: 14px/1.5 system-ui, sans-serif; }
main { max-width: 760px; margin: 0 auto; }
h1 { margin: 0 0 12px; font-size: 16px; }
svg { width: 100%; max-width: ${Math.round(width * 1.25)}px; height: auto; }
.legend { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 0 0 12px; }
.legend i { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 3px; }
.values { margin-top: 20px; overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { padding: 6px 8px; border-bottom: 1px solid var(--genui-grid); text-align: right; font-weight: 400; }
th:first-child { text-align: left; }
thead th { color: var(--genui-quiet); }
</style>
</head>
<body>
<main>
<h1>${escaped(title)}</h1>
${legend}${svg}
<div class="values"><table><thead><tr><th></th>${head}</tr></thead><tbody>${rows.join("")}</tbody></table></div>
</main>
</body>
</html>
`;
}
