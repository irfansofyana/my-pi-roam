// A chart's colours, light and dark, as CSS variables: the series in a fixed order (picked so neighbours stay apart for
// colour-blind readers), and its surface, texts and lines. Written once, for the card and for a saved widget; both say
// `color-scheme`, which `light-dark()` follows.

/** The series' colours in their order: `[light, dark]`. */
export const SERIES_COLORS = [
	["#257de0", "#338ced"],
	["#f47230", "#e76624"],
	["#00b894", "#00a888"],
	["#f2a600", "#d28e05"],
	["#ee7fac", "#e24d8b"],
	["#008a17", "#0aac23"],
] as const;

/** The variables a chart is drawn with. */
export const CHART_COLORS: Readonly<Record<`--genui-${string}`, string>> = {
	...Object.fromEntries(SERIES_COLORS.map(([light, dark], at) => [`--genui-series-${at + 1}`, both(light, dark)])),
	"--genui-surface": both("#ffffff", "#191919"),
	"--genui-text": both("#191919", "#efefef"),
	"--genui-quiet": both("#666666", "#9c9c9c"),
	"--genui-grid": both("#ebebeb", "#2c2c2c"),
	"--genui-axis": both("#c4c4c4", "#4a4a4a"),
};

/** One colour for a light page and one for a dark page. */
function both(light: string, dark: string): string {
	return `light-dark(${light}, ${dark})`;
}
