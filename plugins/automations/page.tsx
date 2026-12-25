// The listed Automations app: all automations the reader may see, their recent runs, pause-all switch and New.

import { Button } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddThing,
	type AppProps,
	ErrorLine,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useHeld,
	useLinks,
	useMakeIn,
	useMessages,
	useThing,
	useThings,
	useWatch,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./automations.module.css";
import {
	AutomationKind,
	type ListedAutomation,
	MyAutomations,
	PlaceSwitchesKind,
	type RunRow,
	SwitchesKind,
} from "./contract.ts";
import { messages } from "./messages.ts";

const MINE_READ = ["list", "runs", "paused"] as const;
const ONE_READ = ["enabled"] as const;
const PAUSED = ["paused"] as const;

/** The Automations app page. */
export function AutomationsPage({ focus, root, path }: AppProps) {
	const { t } = useMessages(messages);
	const hold = useHeld(MyAutomations, {}, MINE_READ);
	const [tab, setTab] = useState<"all" | "runs">("all");
	const [adding, setAdding] = useState(false);
	const place: WorkspaceId =
		focus?.kind === "workspace" ? focus.workspace : (root ?? path[path.length - 1]?.workspace ?? PI_WORKSPACE);
	if (hold.kind === "loading") return null;
	if (hold.kind === "unavailable") return <RowNote>{t("loading")}</RowNote>;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	const { list, runs, paused } = hold.held.data;
	const names = new Map(list.map((row) => [row.automation, row.name]));
	const lastDay = Date.now() - 86_400_000;
	const failed = runs.filter((run) => run.status === "failed" && run.at > lastDay).length;
	const placeIsPaused = list.some((row) => row.workspace === place && row.placePaused);
	return (
		<div className={styles.page} data-automations-page={tab}>
			<div className={styles.head}>
				<h1 className={styles.title}>{t("app")}</h1>
				<div className={styles.tabs} role="tablist" aria-label={t("app")}>
					<button
						aria-selected={tab === "all"}
						className={styles.tab}
						data-automations-tab="all"
						role="tab"
						type="button"
						onClick={() => setTab("all")}
					>
						{t("tabAll")}
					</button>
					<button
						aria-selected={tab === "runs"}
						className={styles.tab}
						data-automations-tab="runs"
						role="tab"
						type="button"
						onClick={() => setTab("runs")}
					>
						{t("tabRuns")}
					</button>
				</div>
				<div className={styles.actions}>
					{failed > 0 ? (
						<Button
							density="compact"
							data-automations-failed=""
							hierarchy="tertiary"
							onClick={() => setTab("runs")}
						>
							{t("failedLately", failed)}
						</Button>
					) : null}
					<Button data-automation-new="" hierarchy="primary" onClick={() => setAdding(true)}>
						{t("newAutomation")}
					</Button>
				</div>
			</div>
			{paused ? <div className={styles.callout}>{t("pausedAll")}</div> : null}
			{placeIsPaused ? <div className={styles.callout}>{t("placePaused")}</div> : null}
			<GlobalPause />
			<PlacePause place={place} />
			{tab === "all" ? (
				list.length === 0 ? (
					<RowList data-automations-none="">
						<li>
							<RowNote>{t("emptyTitle")}</RowNote>
							<RowNote>{t("emptyText")}</RowNote>
						</li>
					</RowList>
				) : (
					<ul className={styles.rows}>
						{list.map((row) => (
							<Row key={row.automation} row={row} />
						))}
					</ul>
				)
			) : runs.length === 0 ? (
				<RowList>
					<li>
						<RowNote>{t("noRuns")}</RowNote>
					</li>
				</RowList>
			) : (
				<Runs runs={runs} names={names} />
			)}
			{adding ? (
				<AddThing
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					start={{ kind: AutomationKind.name }}
					workspace={place}
				/>
			) : null}
		</div>
	);
}

function Row({ row }: { readonly row: ListedAutomation }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const href = links.href({ kind: "thing", workspace: row.workspace, thing: row.automation as never });
	const next =
		row.enabled && row.nextAt > 0
			? new Date(row.nextAt).toLocaleString()
			: row.enabled
				? t("noNextRun")
				: t("disable");
	const last = row.last === null ? "" : ` · ${row.last.status}`;
	const expiry = row.expiresAt > 0 ? ` · ${t("expiresAt", new Date(row.expiresAt).toLocaleString())}` : "";
	return (
		<li>
			<div className={styles.row} data-automation-row={row.automation}>
				<div className={styles.rowMain}>
					<a className={styles.name} href={href}>
						{row.name}
					</a>
					<span className={styles.line}>
						{`${row.triggerSummary} · ${next}${last}${expiry} · ${t("toolsLine", row.tools)}`}
					</span>
				</div>
				<div className={styles.actions}>
					{row.paused ? <span className={styles.badge}>{t("pausedBadge")}</span> : null}
					<RowSwitch row={row} />
				</div>
			</div>
		</li>
	);
}

function RowSwitch({ row }: { readonly row: ListedAutomation }) {
	const { t } = useMessages(messages);
	const hold = useThing(AutomationKind, row.workspace, row.mayEdit ? (row.automation as never) : undefined, ONE_READ);
	const edit = hold.kind === "ready" ? hold.held.can.edit : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const enabled = hold.kind === "ready" ? hold.held.data.enabled : row.enabled;
	return (
		<SwitchRow
			checked={enabled}
			data={{ "data-automation-row-switch": enabled ? "on" : "off" }}
			disabled={edit === undefined || action.pending}
			label={t("switchLabel", row.name)}
			onChange={edit === undefined ? undefined : (on) => void action.run((ctx) => edit.switchOn({ on }, ctx))}
		/>
	);
}

function GlobalPause() {
	const { t } = useMessages(messages);
	const things = useThings(PI_WORKSPACE, { kind: SwitchesKind });
	const id = things.kind === "ready" ? (things.rows[0] ? idOf(SwitchesKind, things.rows[0]) : undefined) : undefined;
	if (id === undefined) return null;
	return <GlobalPauseSwitch id={id} label={t("pauseAll")} />;
}

function GlobalPauseSwitch({ id, label }: { readonly id: string; readonly label: string }) {
	const hold = useThing(SwitchesKind, PI_WORKSPACE, id as never, PAUSED);
	const pause = hold.kind === "ready" ? hold.held.can.pause : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	if (hold.kind !== "ready" || pause === undefined) return null;
	return (
		<RowList>
			<SwitchRow
				checked={hold.held.data.paused}
				data={{ "data-automations-pause": hold.held.data.paused ? "on" : "off" }}
				disabled={action.pending}
				label={label}
				onChange={(paused) => void action.run((ctx) => pause.pauseAll({ paused }, ctx))}
			/>
		</RowList>
	);
}

function PlacePause({ place }: { readonly place: WorkspaceId }) {
	const things = useThings(place, { kind: PlaceSwitchesKind });
	const workspace = useWorkspace(place, []);
	const makes = useWatch(workspace.kind === "ready" ? workspace.held.can.present?.makes : undefined);
	if (place === PI_WORKSPACE) return null;
	if (things.kind !== "ready") return null;
	const row = things.rows[0];
	if (row !== undefined) return <PlacePauseSwitch place={place} id={idOf(PlaceSwitchesKind, row) as string} />;
	if (makes?.includes(PlaceSwitchesKind.name) !== true) return null;
	return <PlacePauseMake place={place} />;
}

function PlacePauseMake({ place }: { readonly place: WorkspaceId }) {
	const { t } = useMessages(messages);
	const makeIn = useMakeIn();
	const action = useAction();
	return (
		<>
			<RowList>
				<SwitchRow
					checked={false}
					data={{ "data-automations-place-pause": "off" }}
					disabled={action.pending}
					label={t("placePause")}
					onChange={(paused) =>
						void action.run((ctx) =>
							makeIn(place, PlaceSwitchesKind, { name: "Place pause", input: { paused } }, ctx),
						)
					}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}

function PlacePauseSwitch({ place, id }: { readonly place: WorkspaceId; readonly id: string }) {
	const { t } = useMessages(messages);
	const hold = useThing(PlaceSwitchesKind, place, id as never, PAUSED);
	const pause = hold.kind === "ready" ? hold.held.can.pause : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const checked = hold.kind === "ready" ? hold.held.data.paused : false;
	return (
		<>
			<RowList>
				<SwitchRow
					checked={checked}
					data={{ "data-automations-place-pause": checked ? "on" : "off" }}
					disabled={pause === undefined || action.pending}
					label={t("placePause")}
					onChange={
						pause === undefined
							? undefined
							: (paused) => void action.run((ctx) => pause.pauseAll({ paused }, ctx))
					}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}

function Runs({ runs, names }: { readonly runs: readonly RunRow[]; readonly names: ReadonlyMap<string, string> }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	return (
		<ul className={styles.runs} data-automations-runs="">
			{runs.map((run) => (
				<li className={styles.run} data-automation-run={run.run} key={`${run.automation}:${run.run}`}>
					<strong>{names.get(run.automation) ?? run.automation}</strong>
					<span className={styles.badge}>{run.status}</span>
					<span>{run.source}</span>
					<span>{new Date(run.at).toLocaleString()}</span>
					{run.session !== "" ? (
						<a href={links.href({ kind: "workspace", workspace: run.session as never })}>{t("openSession")}</a>
					) : null}
					<span>{run.summary || run.error || run.reason}</span>
				</li>
			))}
		</ul>
	);
}
