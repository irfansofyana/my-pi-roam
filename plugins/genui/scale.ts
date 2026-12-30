// The numbers of a chart's drawing: round axis steps, how a value is written, and text cut to a width. Pure, so the
// card and its tests share them.

/** Round steps covering `low` to `high`, zero always among them: about `count`, evenly spaced. */
export function ticksOf(low: number, high: number, count: number): readonly number[] {
	const from = Math.min(0, low);
	// All zero still has an axis to stand on.
	const to = Math.max(0, high) || (from === 0 ? 1 : 0);
	const span = to - from;
	const rough = span / Math.max(1, count);
	const power = 10 ** Math.floor(Math.log10(rough));
	const step = [1, 2, 5, 10].map((each) => each * power).find((each) => each >= rough) ?? 10 * power;
	const first = Math.floor(from / step + 1e-9);
	const last = Math.ceil(to / step - 1e-9);
	// Counted in whole steps, so 0.1 + 0.2 never shows as 0.30000000000000004.
	return Array.from({ length: last - first + 1 }, (_, at) => Number(((first + at) * step).toPrecision(12)));
}

/** A value as the chart writes it: short past ten thousand on the axis (`short`), else grouped with two decimals. */
export function numberText(value: number, short = false): string {
	const options: Intl.NumberFormatOptions =
		short && Math.abs(value) >= 10_000
			? { notation: "compact", maximumFractionDigits: 1 }
			: { maximumFractionDigits: Math.abs(value) < 1 ? 4 : 2 };
	return new Intl.NumberFormat("en-US", options).format(value);
}

/** A value with its unit: `%` follows it at once, a word after a space. */
export function withUnit(value: number, unit: string | undefined): string {
	const text = numberText(value);
	return unit === undefined ? text : unit === "%" ? `${text}%` : `${text} ${unit}`;
}

/** Roughly how wide `text` is at 12px, for room kept before anything is measured. */
export function widthOf(text: string): number {
	return [...text].length * 6.8;
}

/** `text` cut to about `width` pixels, with an ellipsis. */
export function cut(text: string, width: number): string {
	const fits = Math.max(1, Math.floor(width / 6.8));
	const letters = [...text];
	return letters.length <= fits ? text : `${letters.slice(0, Math.max(1, fits - 1)).join("")}…`;
}
