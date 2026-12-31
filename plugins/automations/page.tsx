// The listed Automations app: all automations the reader may see, their recent runs, pause-all switch and New.

import { Button, ButtonLink, Chip, Heading, IconButton, Tabs } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	AddIcon,
	AddThing,
	type AppProps,
	ArrowBackIcon,
	BoltIcon,
	ErrorLine,
	HostedView,
	homePath,
	NotAvailable,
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
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import styles from "./automations.module.css";
import {
	AutomationKind,
	AutomationsApp,
	type ListedAutomation,
	MyAutomations,
	PlaceSwitchesKind,
	type RunRow,
	type RunStatus,
	SwitchesKind,
} from "./contract.ts";
import { whenText } from "./form.ts";
import { messages } from "./messages.ts";

const MINE_READ = ["list", "runs", "paused"] as const;
const LIST_READ = ["list"] as const;
const ONE_READ = ["enabled"] as const;
const PAUSED = ["paused"] as const;

const NO_PIECE = [] as const;
/** An automation's view has no piece of its own, so there is nothing to move to. */
const stay = () => {};

/** The Automations app: the automation its address names, else the list. */
export function AutomationsPage(props: AppProps) {
	const { focus, path } = props;
	const { t } = useMessages(messages);
	const links = useLinks();
	const mine = useHeld(MyAutomations, {}, LIST_READ);
	const chosen = focus?.kind === "thing" ? focus : undefined;
	const listed = mine.kind === "ready" ? mine.held.data.list : [];
	if (chosen === undefined || !listed.some((row) => row.automation === (chosen.thing as string)))
		return (
			<>
				<div className={styles.back}>
					<ButtonLink
						data-automations-to-coding=""
						hierarchy="tertiary"
						href={homePath([], CodingApp)}
						iconStart={<ArrowBackIcon />}
					>
						{t("toCoding")}
					</ButtonLink>
				</div>
				<AutomationList {...props} />
			</>
		);
	// The highest place the reader is in: from there the list has all they can reach.
	const top = path.find((row) => row.present)?.workspace ?? chosen.workspace;
	return (
		<div data-automations-one={chosen.thing}>
			<div className={styles.back}>
				<IconButton
					aria-label={t("backToList")}
					data-automations-to-list=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => links.open({ kind: "workspace", workspace: top }, { kind: "app", app: AutomationsApp })}
					title={t("backToList")}
				>
					<ArrowBackIcon />
				</IconButton>
			</div>
			<HostedView onPiece={stay} piece={NO_PIECE} target={chosen} />
		</div>
	);
}

/** Every automation the reader may see, and their recent runs. */
function AutomationList({ focus, root, path }: AppProps) {
	const { t } = useMessages(messages);
	const hold = useHeld(MyAutomations, {}, MINE_READ);
	const [tab, setTab] = useState<"all" | "runs">("all");
	const [adding, setAdding] = useState(false);
	const place: WorkspaceId =
		focus?.kind === "workspace" ? focus.workspace : (root ?? path[path.length - 1]?.workspace ?? PI_WORKSPACE);
	// At Pi itself "Pause all" already covers the place, so its own switch shows only to undo a pause set there before.
	const atPi = place === PI_WORKSPACE || place === path[0]?.workspace;
	if (hold.kind === "loading") {
		return (
			<output className={styles.loading} data-automations-loading="">
				<WorkingMark working /> {t("loading")}
			</output>
		);
	}
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	const { list, runs, paused } = hold.held.data;
	const names = new Map(list.map((row) => [row.automation, row.name]));
	const lastDay = Date.now() - 86_400_000;
	const failed = runs.filter((run) => run.status === "failed" && run.at > lastDay).length;
	const placeIsPaused = list.some((row) => row.workspace === place && row.placePaused);
	return (
		<div className={styles.page} data-automations-page={tab}>
			<header className={styles.head}>
				<span aria-hidden="true" className={styles.headIcon}>
					<BoltIcon />
				</span>
				<div className={styles.headText}>
					<Heading className={styles.title} level={2}>
						{t("app")}
					</Heading>
				</div>
				<div className={styles.headActions}>
					{failed > 0 ? (
						<Button
							density="compact"
							data-automations-failed=""
							hierarchy="tertiary"
							semantic="negative"
							onClick={() => setTab("runs")}
						>
							{t("failedLately", failed)}
						</Button>
					) : null}
					<Button
						data-automation-new=""
						hierarchy="primary"
						iconStart={<AddIcon />}
						onClick={() => setAdding(true)}
					>
						{t("newAutomation")}
					</Button>
				</div>
			</header>
			{paused ? <p className={styles.callout}>{t("pausedAll")}</p> : null}
			{placeIsPaused ? <p className={styles.callout}>{t("placePaused")}</p> : null}
			<Tabs.Root value={tab} onValueChange={(next) => setTab(next === "runs" ? "runs" : "all")}>
				<Tabs.List aria-label={t("app")} className={styles.tabs}>
					<Tabs.Tab data-automations-tab="all" value="all">
						{t("tabAll")}
					</Tabs.Tab>
					<Tabs.Tab data-automations-tab="runs" value="runs">
						{t("tabRuns")}
					</Tabs.Tab>
					<Tabs.Indicator className={styles.tabIndicator} />
				</Tabs.List>
				<Tabs.Panel className={styles.panel} value="all">
					<GlobalPause />
					{atPi && !placeIsPaused ? null : <PlacePause place={place} />}
					{list.length === 0 ? (
						<RowList data={{ "data-automations-none": "" }}>
							<li>
								<RowNote>{t("emptyTitle")}</RowNote>
								<RowNote>{t("emptyText")}</RowNote>
							</li>
						</RowList>
					) : (
						<RowList>
							{list.map((row) => (
								<Row key={row.automation} row={row} />
							))}
						</RowList>
					)}
				</Tabs.Panel>
				<Tabs.Panel className={styles.panel} value="runs">
					{runs.length === 0 ? (
						<RowList>
							<li>
								<RowNote>{t("noRuns")}</RowNote>
							</li>
						</RowList>
					) : (
						<Runs runs={runs} names={names} />
					)}
				</Tabs.Panel>
			</Tabs.Root>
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

/** One automation's row in the list: a link to its page, its schedule in the second line, and its switch. */
function Row({ row }: { readonly row: ListedAutomation }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const href = links.href({ kind: "thing", workspace: row.workspace, thing: row.automation as never });
	const hold = useThing(AutomationKind, row.workspace, row.mayEdit ? (row.automation as never) : undefined, ONE_READ);
	const edit = hold.kind === "ready" ? hold.held.can.edit : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const enabled = hold.kind === "ready" ? hold.held.data.enabled : row.enabled;
	const next = row.enabled && row.nextAt > 0 ? whenText(row.nextAt) : row.enabled ? t("noNextRun") : t("disable");
	const line = [
		row.paused ? t("pausedBadge") : undefined,
		row.triggerSummary,
		next,
		row.last === null ? undefined : t("lastRun", row.last.status),
		row.expiresAt > 0 ? t("expiresAt", whenText(row.expiresAt)) : undefined,
		t("toolsLine", row.tools),
	]
		.filter((part): part is string => part !== undefined)
		.join(" · ");
	return (
		<SwitchRow
			checked={enabled}
			data={{ "data-automation-row": row.automation, "data-automation-row-switch": enabled ? "on" : "off" }}
			description={line}
			disabled={edit === undefined || action.pending}
			href={href}
			Icon={BoltIcon}
			label={row.name}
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
					<div className={styles.runHead}>
						<span className={styles.runName}>{names.get(run.automation) ?? run.automation}</span>
						<Chip.Root density="compact" semantic={RUN_SEMANTIC[run.status]} variant="soft">
							<Chip.Label>{run.status}</Chip.Label>
						</Chip.Root>
						<span className={styles.runMeta}>
							{run.source} · {whenText(run.at)}
						</span>
						{run.session !== "" ? (
							<a
								className={styles.runLink}
								href={links.href({ kind: "workspace", workspace: run.session as never })}
							>
								{t("openSession")}
							</a>
						) : null}
					</div>
					{run.summary || run.error || run.reason ? (
						<RowNote>{run.summary || run.error || run.reason}</RowNote>
					) : null}
				</li>
			))}
		</ul>
	);
}

const RUN_SEMANTIC: Record<RunStatus, "positive" | "negative" | "warning" | "neutral"> = {
	done: "positive",
	failed: "negative",
	waiting_for_approval: "warning",
	pending: "neutral",
	running: "neutral",
	skipped: "neutral",
	stopped: "neutral",
};
