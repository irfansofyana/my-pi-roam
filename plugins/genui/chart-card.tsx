// The `show_chart` tool's card: the chart in the transcript with its legend, its values as a table one press away, and
// Save as widget, which keeps it as one of Pi Roam's own HTML widgets in the session.

import { Button } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { ErrorLine, useAction, useLinks, useMakeIn, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ToolCall, type ToolCard, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { CHART_COLORS } from "./chart-colors.ts";
import { ChartFigure, colorOf } from "./chart-figure.tsx";
import { chartWidget } from "./chart-widget.ts";
import type { Chart } from "./contract.ts";
import styles from "./genui.module.css";
import { messages } from "./messages.ts";
import { withUnit } from "./scale.ts";

/** The `show_chart` call's card. */
export const CHART_CARD: ToolCard = {
	describe: () => ({ kind: "tool", verb: messages.message("cardDrew") }),
	running: () => ({ kind: "tool", verb: messages.message("cardDrawing") }),
	summary: (count, place) => ({
		message: messages.message(place === "first" ? "cardDrewFirst" : "cardDrewLater", count),
		count,
	}),
	hasResult: (call) => chartOf(call) !== undefined,
	result: ({ call }) => {
		const chart = chartOf(call);
		return chart === undefined ? null : <ChartCard call={call} chart={chart} />;
	},
};

/** The chart a finished call kept, which its tool checked. */
function chartOf({ status, details }: ToolCall): Chart | undefined {
	return status === "done" ? (details as { readonly chart?: Chart } | undefined)?.chart : undefined;
}

/** The chart, its legend or its table, and what can be done with it. */
function ChartCard({ call, chart }: { readonly call: ToolCall; readonly chart: Chart }) {
	const { t } = useMessages(messages);
	const [table, setTable] = useState(false);
	const [width, setWidth] = useState(0);
	const [saved, setSaved] = useState<ThingId | undefined>(undefined);
	const plot = useRef<HTMLDivElement>(null);
	const make = useMakeIn();
	const action = useAction();
	const links = useLinks();
	const side = useSessionSide();
	useEffect(() => {
		const box = plot.current;
		if (box === null) return;
		const seen = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
		seen.observe(box);
		return () => seen.disconnect();
	}, []);
	const save = async () => {
		const svg = plot.current?.querySelector("svg")?.outerHTML;
		if (svg === undefined) return;
		const args = { name: chart.title, input: { html: chartWidget(chart, svg, width) } };
		const done = await action.run((ctx) => make(call.session, WidgetKind, args, ctx));
		if (done.kind === "done") setSaved(done.value.thing);
	};
	const open = (thing: ThingId) =>
		side === undefined ? links.open({ kind: "thing", workspace: call.session, thing }) : side.open(thing);
	return (
		<figure className={styles.card} data-genui-chart={chart.type} style={CHART_COLORS as CSSProperties}>
			<figcaption className={styles.head}>
				<span className={styles.title}>{chart.title}</span>
				{chart.unit === undefined ? null : <span className={styles.quiet}>{t("unitIn", chart.unit)}</span>}
			</figcaption>
			{chart.series.length < 2 ? null : (
				<div className={styles.legend} data-genui-legend="">
					{chart.series.map(({ name }, at) => (
						<span className={styles.key} key={name}>
							<span className={styles.swatch} style={{ background: colorOf(at) }} />
							{name}
						</span>
					))}
				</div>
			)}
			{/* Kept while the table shows: a save reads the drawing from it. */}
			<div hidden={table} ref={plot}>
				{width === 0 ? null : <ChartFigure chart={chart} width={width} />}
			</div>
			{table ? <ChartTable chart={chart} /> : null}
			<div className={styles.actions}>
				<Button
					data-genui-table=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => setTable((shown) => !shown)}
				>
					{t(table ? "showChart" : "showTable")}
				</Button>
				{saved === undefined ? (
					<Button
						data-genui-save=""
						density="compact"
						disabled={table}
						hierarchy="tertiary"
						onClick={() => void save()}
						pending={action.pending}
					>
						{t("saveWidget")}
					</Button>
				) : (
					<Button data-genui-open="" density="compact" hierarchy="tertiary" onClick={() => open(saved)}>
						{t("openWidget")}
					</Button>
				)}
			</div>
			<ErrorLine text={action.error} />
		</figure>
	);
}

/** Every value of the chart, one row per label. */
function ChartTable({ chart }: { readonly chart: Chart }) {
	return (
		<div className={styles.tableBox}>
			<table className={styles.table}>
				<thead>
					<tr>
						<th />
						{chart.series.map(({ name }) => (
							<th key={name} scope="col">
								{name}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{chart.labels.map((label, row) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: two labels may be the same; the rows never reorder.
						<tr key={row}>
							<th scope="row">{label}</th>
							{chart.series.map(({ name, values }) => {
								const value = values[row];
								return (
									<td key={name}>
										{value === null || value === undefined ? "–" : withUnit(value, chart.unit)}
									</td>
								);
							})}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
