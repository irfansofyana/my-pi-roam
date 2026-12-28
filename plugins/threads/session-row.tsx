// A session's row in the Threads tab: the coding app's own `RailRowView` (its name, status mark, time, link and
// right-click menu) with a second line of ours — status word, machine, project and pull requests — and quick actions
// (Snooze and Settle, or Wake and Reopen) under the pointer or focus.

import { Button } from "@earendil-works/elanor-react";
import { type Context, type SelectionRow, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	CloudIcon,
	ComputerIcon,
	ErrorLine,
	useAction,
	useMessages,
	useRegistry,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { markOf, TimeAgo, useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { memo, useMemo } from "react";
import { ask } from "./asking.ts";
import { ThreadsSessionContext } from "./contract.web.ts";
import { giveBack, settle } from "./filing.ts";
import { filingOf, type Group } from "./grouping.ts";
import { heldMarks } from "./marks-held.ts";
import { messages } from "./messages.ts";
import { wakeLabel } from "./presets.ts";
import { PullLinks } from "./pull-links.tsx";
import styles from "./threads.module.css";

type Row = SelectionRow<WorkspaceId>;

/** The machines' names, and which of them Pi Roam itself runs on. */
export type Machines = {
	readonly names: ReadonlyMap<string, string>;
	readonly here: ReadonlySet<string>;
};

/** The machines below `root`, named, and which are This device's. */
export function useMachineNames(root: WorkspaceId): Machines {
	const machines = useMachines(root);
	const devices = useThings(root, { kind: ThisDevice });
	const named = machines.kind === "ready" ? machines.rows : undefined;
	const here = devices.kind === "ready" ? devices.rows : undefined;
	return useMemo(
		() => ({
			names: new Map(named?.map(({ machine, name }) => [machine, name])),
			here: new Set(here?.map(({ thing }) => thing)),
		}),
		[named, here],
	);
}

/**
 * A Selection's row as the rail's row: present (a Selection lists only rows its reader is present in) with the row's
 * facts and marks; its path its parent and itself, all a Selection's row names (`RailRow`).
 */
export function railRowOf(row: Row): RailRow {
	return {
		kind: "workspace",
		workspace: row.row,
		workspaceKind: row.kind,
		name: row.name,
		path: [row.parent, row.row],
		presence: {
			kind: "present",
			touchedAt: row.touchedAt,
			attention: row.attention,
			summary: row.summary,
			marks: row.marks,
		},
		// A Selection's row says nothing of the place's own access: no mark here.
		access: undefined,
	};
}

type Run = (work: (ctx: Context) => Promise<unknown>) => void;

/** One session's two-line row, made again only when what it shows changes. */
export const SessionRow = memo(function SessionRow({
	model,
	machines,
	row,
	group,
	asks,
	now,
}: {
	readonly model: RailModel;
	readonly machines: Machines;
	readonly row: Row;
	readonly group: Group;
	readonly asks: boolean;
	readonly now: number;
}) {
	const railRow = useMemo(() => railRowOf(row), [row]);
	const contexts = useRegistry(ThreadsSessionContext);
	const action = useAction();
	const run: Run = (work) => {
		void action.run(work);
	};
	return (
		<div className={styles.sessionRow} data-threads-row={row.row}>
			<div className={styles.main}>
				<RailRowView model={model} row={railRow} />
			</div>
			<SessionStatus asks={asks} group={group} now={now} row={row} />
			<QuickActions group={group} row={row} run={run} />
			<div className={styles.about}>
				{(contexts ?? []).map((entry) => {
					const Context = entry.component;
					return <Context key={entry.id} name={row.name} session={sessionOf(row.row)} workspace={row.parent} />;
				})}
				<Place machines={machines} model={model} row={row} />
				<PullLinks session={sessionOf(row.row)} />
			</div>
			<ErrorLine text={action.error} />
		</div>
	);
});

/** What the session is at: wakes at (snoozed), needs you, failed, working, done; nothing for an idle one. */
function SessionStatus({
	row,
	group,
	asks,
	now,
}: {
	readonly row: Row;
	readonly group: Group;
	readonly asks: boolean;
	readonly now: number;
}) {
	const { t } = useMessages(messages);
	if (group === "snoozed") {
		const until = filingOf(row.marks).until;
		const label = wakeLabel(until, now);
		return (
			<span className={styles.status} data-threads-status="snoozed">
				{label === undefined ? t("snoozedIndefinitely") : t("wakesAt", label)}
			</span>
		);
	}
	if (asks)
		return (
			<span className={styles.status} data-threads-status="needs-you">
				{t("needsYou")}
			</span>
		);
	switch (markOf(row)) {
		case "failed":
			return (
				<span className={styles.status} data-threads-status="failed">
					{t("failed")}
				</span>
			);
		case "unread":
			return (
				<span className={styles.status} data-threads-status="done">
					{t("done")}
				</span>
			);
		// Use the same coding-app working mark as the Projects tree; its group says Working in words.
		case "working":
			return (
				<span className={styles.status} data-threads-working="" role="img" aria-label={t("markWorking")}>
					<WorkingMark working />
				</span>
			);
		// An idle row ends in how long ago it was last active, as the coding row's own end does.
		case "idle":
			return (
				<span className={styles.status} data-threads-status="idle">
					<TimeAgo at={row.touchedAt} />
				</span>
			);
	}
}

/** Where the session runs and what for: its machine, then its project (outside one, its own folder's name). */
function Place({
	row,
	model,
	machines,
}: {
	readonly row: Row;
	readonly model: RailModel;
	readonly machines: Machines;
}) {
	const { t } = useMessages(messages);
	const where = useConversationLocation(sessionOf(row.row), undefined);
	const parent = model.source.useName(row.parent);
	const location = where.kind === "ready" ? where.chosen : null;
	// A session made without a folder works in a scratch folder named by its id.
	const folder = location?.folder.split(/[/\\]/).findLast((part) => part !== "");
	const own = folder === undefined || folder === row.row ? undefined : folder;
	const project = row.parent === model.root ? own : parent.kind === "ready" ? parent.value : undefined;
	const machine = location === null ? undefined : (machines.names.get(location.machine) ?? t("otherMachine"));
	// This device is the default place: its icon alone says it, the name (and the dot separator) only for another machine.
	const here = location !== null && machines.here.has(location.machine);
	if (location === null && project === undefined) return null;
	return (
		<span className={styles.place}>
			{location === null || machine === undefined ? null : here ? (
				<span aria-label={machine} className={styles.machine} data-threads-machine={location.machine} role="img">
					<ComputerIcon className={styles.machineIcon} />
				</span>
			) : (
				<span className={styles.machine} data-threads-machine={location.machine}>
					<CloudIcon aria-hidden="true" className={styles.machineIcon} />
					<span className={styles.machineName}>{machine}</span>
				</span>
			)}
			{location !== null && machine !== undefined && !here && project !== undefined ? (
				<span aria-hidden="true" className={styles.separator}>
					·
				</span>
			) : null}
			{project === undefined ? (
				row.parent === model.root && location !== null ? (
					<span className={styles.project}>
						<span className={styles.projectName}>{t("noProject")}</span>
					</span>
				) : null
			) : (
				<span className={styles.project} data-threads-project="">
					<span className={styles.projectName}>{project}</span>
				</span>
			)}
		</span>
	);
}

/** The buttons under a pointer or focus: Snooze and Settle, or Wake and Reopen. */
function QuickActions({ row, group, run }: { readonly row: Row; readonly group: Group; readonly run: Run }) {
	const { t } = useMessages(messages);
	const session = row.row;
	if (group === "snoozed" || group === "settled") {
		return (
			<span className={styles.quick} data-threads-quick="">
				<Button
					density="compact"
					hierarchy="tertiary"
					onClick={() => run((ctx) => giveBack(heldMarks(), session, Date.now(), ctx))}
				>
					{t(group === "snoozed" ? "wake" : "unsettle")}
				</Button>
			</span>
		);
	}
	return (
		<span className={styles.quick} data-threads-quick="">
			<Button
				density="compact"
				hierarchy="tertiary"
				onClick={() => ask({ session, name: row.name, failed: row.attention === "failed" })}
			>
				{t("snoozeShort")}
			</Button>
			{row.attention === "working" ? null : (
				<Button
					density="compact"
					hierarchy="tertiary"
					onClick={() => run((ctx) => settle(heldMarks(), session, row, ctx))}
				>
					{t("settle")}
				</Button>
			)}
		</span>
	);
}
