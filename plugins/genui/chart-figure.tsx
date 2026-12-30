// A chart as SVG: horizontal bars (long names fit, also on a phone) or lines over one axis. Every colour is a CSS
// variable (`chart-colors.ts`), so the same markup draws in the card and in a saved widget, light and dark. Pointing at
// a line chart, or the arrow keys on it, reads one label's values of every series.

import { type KeyboardEvent, type PointerEvent, useState } from "react";
import type { Chart } from "./contract.ts";
import styles from "./genui.module.css";
import { cut, numberText, ticksOf, widthOf, withUnit } from "./scale.ts";

/** A bar's thickness and the gap between a group's bars, in pixels. */
const BAR = 16;
const BAR_GAP = 2;
/** The gap between two labels' groups of bars. */
const GROUP_GAP = 12;
/** The plot's height of a line chart. */
const LINE_HEIGHT = 220;
/** The axis texts' size and font, in the SVG itself: a saved widget has no stylesheet of ours. */
const TEXT = { fontSize: 12, fontFamily: "inherit" } as const;

/** Series `at`'s colour: by its place among the series, never by its value. */
export const colorOf = (at: number) => `var(--genui-series-${at + 1})`;

/** Every value a chart has. */
const valuesOf = ({ series }: Chart) => series.flatMap(({ values }) => values.filter((value) => value !== null));

/** The chart drawn `width` pixels wide. */
export function ChartFigure({ chart, width }: { readonly chart: Chart; readonly width: number }) {
	return chart.type === "bar" ? <Bars chart={chart} width={width} /> : <Lines chart={chart} width={width} />;
}

/** A bar from the baseline to its value: square where it starts, rounded where it ends. */
function barPath(from: number, to: number, y: number): string {
	const length = Math.abs(to - from);
	const r = Math.min(4, length);
	const way = to >= from ? 1 : -1;
	const corner = way === 1 ? 1 : 0;
	return (
		`M${from},${y} H${to - way * r} A${r},${r} 0 0 ${corner} ${to},${y + r} ` +
		`V${y + BAR - r} A${r},${r} 0 0 ${corner} ${to - way * r},${y + BAR} H${from} Z`
	);
}

/** Horizontal bars, each with its value at its end. */
function Bars({ chart, width }: { readonly chart: Chart; readonly width: number }) {
	const { labels, series, unit } = chart;
	const values = valuesOf(chart);
	const ticks = ticksOf(Math.min(...values), Math.max(...values), Math.max(2, Math.floor(width / 140)));
	const low = ticks[0]!;
	const high = ticks.at(-1)!;
	const names = Math.min(width * 0.36, Math.max(...labels.map(widthOf)) + 4);
	const ends = Math.max(...values.map((value) => widthOf(numberText(value)))) + 8;
	const left = names + 10 + (low < 0 ? ends : 0);
	const right = Math.max(left + 40, width - ends);
	const x = (value: number) => left + ((value - low) / (high - low)) * (right - left);
	const group = series.length * BAR + (series.length - 1) * BAR_GAP;
	const height = labels.length * (group + GROUP_GAP);
	return (
		<svg
			aria-label={chart.title}
			height={height + 22}
			role="img"
			viewBox={`0 0 ${width} ${height + 22}`}
			width={width}
		>
			{ticks.map((tick) => (
				<g key={tick}>
					<line
						stroke={tick === 0 ? "var(--genui-axis)" : "var(--genui-grid)"}
						x1={x(tick)}
						x2={x(tick)}
						y1={0}
						y2={height}
					/>
					<text {...TEXT} fill="var(--genui-quiet)" textAnchor="middle" x={x(tick)} y={height + 16}>
						{numberText(tick, true)}
					</text>
				</g>
			))}
			{labels.map((label, row) => {
				const top = row * (group + GROUP_GAP) + GROUP_GAP / 2;
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: two rows may have the same name; a drawn chart never reorders.
					<g key={row}>
						<text
							{...TEXT}
							dominantBaseline="central"
							fill="var(--genui-text)"
							textAnchor="end"
							x={names}
							y={top + group / 2}
						>
							<title>{label}</title>
							{cut(label, names)}
						</text>
						{series.map(({ name, values: own }, at) => {
							const value = own[row];
							if (value === null || value === undefined) return null;
							const y = top + at * (BAR + BAR_GAP);
							return (
								<g data-genui-bar="" key={name}>
									<title>{`${label}${series.length > 1 ? ` · ${name}` : ""}: ${withUnit(value, unit)}`}</title>
									<path d={barPath(x(0), x(value), y)} fill={colorOf(at)} />
									<text
										{...TEXT}
										dominantBaseline="central"
										fill="var(--genui-text)"
										textAnchor={value < 0 ? "end" : "start"}
										x={x(value) + (value < 0 ? -6 : 6)}
										y={y + BAR / 2}
									>
										{numberText(value)}
									</text>
								</g>
							);
						})}
					</g>
				);
			})}
		</svg>
	);
}

/** Runs of neighbouring values: a missing one breaks the line rather than being drawn through. */
function runsOf(values: readonly (number | null)[]): readonly (readonly { at: number; value: number }[])[] {
	const runs: { at: number; value: number }[][] = [[]];
	for (const [at, value] of values.entries()) {
		if (value === null) runs.push([]);
		else runs.at(-1)!.push({ at, value });
	}
	return runs.filter((run) => run.length > 0);
}

/** Lines over the labels, with the pointed label's values of every series. */
function Lines({ chart, width }: { readonly chart: Chart; readonly width: number }) {
	const { labels, series, unit } = chart;
	const [at, setAt] = useState<number | undefined>(undefined);
	const values = valuesOf(chart);
	const ticks = ticksOf(Math.min(...values), Math.max(...values), 4);
	const low = ticks[0]!;
	const high = ticks.at(-1)!;
	const left = Math.max(...ticks.map((tick) => widthOf(numberText(tick, true)))) + 10;
	const right = width - 12;
	const top = 8;
	const bottom = top + LINE_HEIGHT;
	const last = Math.max(1, labels.length - 1);
	const x = (index: number) => (labels.length === 1 ? (left + right) / 2 : left + (index / last) * (right - left));
	const y = (value: number) => bottom - ((value - low) / (high - low)) * (bottom - top);
	// Every label that has room, always the first; the last is dropped rather than drawn over its neighbour.
	const every = Math.max(1, Math.ceil(((Math.max(...labels.map(widthOf)) + 12) * labels.length) / (right - left)));
	const move = (event: PointerEvent<SVGSVGElement>) => {
		const box = event.currentTarget.getBoundingClientRect();
		const share = (((event.clientX - box.left) / box.width) * width - left) / (right - left);
		setAt(Math.min(labels.length - 1, Math.max(0, Math.round(share * last))));
	};
	const press = (event: KeyboardEvent) => {
		const way = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
		if (way === 0) return;
		event.preventDefault();
		setAt((now) => Math.min(labels.length - 1, Math.max(0, now === undefined ? 0 : now + way)));
	};
	return (
		<div className={styles.plot}>
			<svg
				aria-label={chart.title}
				height={bottom + 24}
				onBlur={() => setAt(undefined)}
				onKeyDown={press}
				onPointerLeave={() => setAt(undefined)}
				onPointerDown={move}
				onPointerMove={move}
				role="img"
				// biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys read the values a pointer reads.
				tabIndex={0}
				viewBox={`0 0 ${width} ${bottom + 24}`}
				width={width}
			>
				{ticks.map((tick) => (
					<g key={tick}>
						<line
							stroke={tick === 0 ? "var(--genui-axis)" : "var(--genui-grid)"}
							x1={left}
							x2={right}
							y1={y(tick)}
							y2={y(tick)}
						/>
						<text
							{...TEXT}
							dominantBaseline="central"
							fill="var(--genui-quiet)"
							textAnchor="end"
							x={left - 8}
							y={y(tick)}
						>
							{numberText(tick, true)}
						</text>
					</g>
				))}
				{labels.map((label, index) =>
					index % every === 0 ? (
						<text
							{...TEXT}
							fill="var(--genui-quiet)"
							// biome-ignore lint/suspicious/noArrayIndexKey: two points may have the same name; a drawn chart never reorders.
							key={index}
							textAnchor={index === 0 ? "start" : index === labels.length - 1 ? "end" : "middle"}
							x={index === 0 ? left : x(index)}
							y={bottom + 18}
						>
							{cut(label, (right - left) / 2)}
						</text>
					) : null,
				)}
				{at === undefined ? null : (
					<line data-genui-crosshair="" stroke="var(--genui-axis)" x1={x(at)} x2={x(at)} y1={top} y2={bottom} />
				)}
				{series.map(({ name, values: own }, index) => (
					<g key={name}>
						<title>{name}</title>
						{runsOf(own).map((run) => (
							<g key={run[0]!.at}>
								<polyline
									fill="none"
									points={run.map((point) => `${x(point.at)},${y(point.value)}`).join(" ")}
									stroke={colorOf(index)}
									strokeLinecap="round"
									strokeLinejoin="round"
									strokeWidth={2}
								/>
								{run
									.filter((point) => point.at === at || run.length === 1 || point.at === own.length - 1)
									.map((point) => (
										<circle
											cx={x(point.at)}
											cy={y(point.value)}
											fill={colorOf(index)}
											key={point.at}
											r={4}
											stroke="var(--genui-surface)"
											strokeWidth={2}
										/>
									))}
							</g>
						))}
					</g>
				))}
			</svg>
			{at === undefined ? null : (
				<div
					aria-live="polite"
					className={styles.tooltip}
					data-genui-tooltip=""
					style={x(at) > width / 2 ? { right: width - x(at) + 10 } : { left: x(at) + 10 }}
				>
					<span className={styles.quiet}>{labels[at]}</span>
					{series.map(({ name, values: own }, index) => {
						const value = own[at];
						return (
							<span className={styles.key} key={name}>
								<span className={styles.keyLine} style={{ background: colorOf(index) }} />
								<strong>{value === null || value === undefined ? "–" : withUnit(value, unit)}</strong>
								{series.length > 1 ? <span className={styles.quiet}>{name}</span> : null}
							</span>
						);
					})}
				</div>
			)}
		</div>
	);
}
