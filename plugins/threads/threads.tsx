// The Threads tab: the sessions anywhere below the rail's root, grouped by what they need from the person, and the
// archived sessions below it. Each Selection is one slice of the stored marks and row facts; the page pools them into
// the groups (`grouping.ts`), as a server condition can't read the clock nor the person's open requests. A row is the
// coding app's own `RailRowView` with our second line and quick actions (`session-row.tsx`), so opening, the row
// menu, dragging and the session's status mark stay the app's.

import { Button, SideNavigation } from "@earendil-works/elanor-react";
import {
	type ArchivedRow,
	bool,
	type Context,
	MyMarks,
	nullable,
	type SelectionRow,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	KeyboardArrowDownIcon,
	useAction,
	useArchived,
	useHeld,
	useLinks,
	useMessages,
	usePageSlot,
	useSelection,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { useEffect, useId, useRef } from "react";
import {
	PinnedSessions,
	ReturnedSessions,
	RevivedSessions,
	SettledSessions,
	SnoozedSessions,
	UnfiledSessions,
	WorkingSessions,
} from "./contract.ts";
import { giveBack } from "./filing.ts";
import { filingOf, type Group, grouped, nextWake, returnedAt, type Waiting } from "./grouping.ts";
import { messages } from "./messages.ts";
import { RAIL_SCREEN } from "./screen.ts";
import { type Machines, SessionRow, useMachineNames } from "./session-row.tsx";
import styles from "./threads.module.css";
import { useNow } from "./use-now.ts";
import { useWaiting } from "./use-waiting.ts";
import { threadsWeb } from "./web-plugin.ts";

type Row = SelectionRow<WorkspaceId>;
type AnyList = ReturnType<typeof useSelection<WorkspaceId>>;
type ArchivedHold = ReturnType<typeof useArchived>;

const NO_READ = [] as const;

/** The person's folds, kept on this device; `null`: as the group starts. */
export const Folds = threadsWeb.pageSlot("fold", {
	initial: null as boolean | null,
	stored: { version: 1, schema: nullable(bool()) },
});

/** The groups that start open; Open, Pinned and Working start open, Snoozed, Settled and Archived start folded. */
const STARTS_OPEN: ReadonlySet<Group> = new Set(["open", "pinned", "working"]);

const rowsOf = (list: AnyList): readonly Row[] => (list.kind === "ready" ? list.rows : []);

/** The Threads tab over `model`: the person's sessions, grouped. */
export function Threads({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const { root } = model;
	const options = { workspace: root, ...RAIL_SCREEN };
	const unfiled = useSelection(UnfiledSessions, options);
	const returned = useSelection(ReturnedSessions, options);
	const revived = useSelection(RevivedSessions, options);
	const pinned = useSelection(PinnedSessions, options);
	const working = useSelection(WorkingSessions, options);
	const snoozed = useSelection(SnoozedSessions, options);
	const settled = useSelection(SettledSessions, options);
	const archived = useArchived(root, RAIL_SCREEN);
	const machines = useMachineNames(root);
	const lists: readonly AnyList[] = [unfiled, returned, revived, pinned, working, snoozed, settled];
	const rows = lists.flatMap(rowsOf);
	const waiting = useWaiting();
	const now = useNow(nextWake(rowsOf(snoozed), Date.now()));
	useReturns(rowsOf(snoozed), waiting, now);
	const groups = grouped(rows, waiting, now);
	const shared = { machines, now, waiting };
	if (unfiled.kind === "unavailable") return <p className={styles.empty}>{t("unavailable")}</p>;
	const failed = lists.find((list) => list.kind === "failed");
	const more = nextPages(lists);
	return (
		<div className={styles.threads} data-threads-panel={root}>
			{failed !== undefined && failed.kind === "failed" ? <ErrorLine text={failed.error} /> : null}
			{groups.pinned.length > 0 ? (
				<GroupBlock model={model} root={root} group="pinned" label={t("pinned")} rows={groups.pinned} {...shared} />
			) : null}
			<GroupBlock
				empty={t("emptyOpen")}
				label={t("open")}
				model={model}
				root={root}
				group="open"
				rows={groups.open}
				{...shared}
			/>
			{groups.working.length > 0 ? (
				<GroupBlock
					model={model}
					root={root}
					group="working"
					label={t("working")}
					rows={groups.working}
					{...shared}
				/>
			) : null}
			{groups.snoozed.length > 0 ? (
				<GroupBlock
					model={model}
					root={root}
					group="snoozed"
					label={t("snoozed")}
					rows={groups.snoozed}
					{...shared}
				/>
			) : null}
			{groups.settled.length > 0 ? (
				<GroupBlock
					model={model}
					root={root}
					group="settled"
					label={t("settled")}
					rows={groups.settled}
					{...shared}
				/>
			) : null}
			<ArchivedBlock root={root} archived={archived} />
			{more === undefined ? null : <MoreButton label={t("more")} more={more} />}
		</div>
	);
}

/** Stores each snooze that is over as a return, once: the group already shows it, and a refused write isn't repeated. */
function useReturns(rows: readonly Row[], waiting: Waiting, now: number): void {
	const hold = useHeld(MyMarks, {}, NO_READ);
	const marks = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(marks);
	const asked = useRef(new Set<string>());
	useEffect(() => {
		if (marks === undefined) return;
		for (const row of rows) {
			const at = returnedAt(row, waiting.get(row.row), now);
			const key = `${row.row} ${filingOf(row.marks).until}`;
			if (at === undefined || asked.current.has(key)) continue;
			asked.current.add(key);
			void overlap((ctx) => giveBack((args, each) => marks.plain.set(args, each), row.row, at, ctx));
		}
	}, [marks, overlap, rows, waiting, now]);
}

/** Loads the next page of every list that has one; `undefined`: none has. */
function nextPages(lists: readonly AnyList[]): ((ctx: Context) => Promise<unknown>) | undefined {
	const due = lists.flatMap((list) => (list.kind === "ready" && list.moreAfter ? [list.more] : []));
	if (due.length === 0) return undefined;
	return (ctx) => Promise.all(due.map((more) => more(ctx)));
}

/** A button loading the next page of a list (or of all the grouped lists at once). */
function MoreButton({ label, more }: { readonly label: string; readonly more: (ctx: Context) => Promise<unknown> }) {
	const action = useAction();
	return (
		<>
			<Button
				className={styles.more}
				hierarchy="tertiary"
				onClick={() => {
					void action.run(more);
				}}
			>
				{label}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}

type GroupBlockProps = {
	readonly model: RailModel;
	readonly root: WorkspaceId;
	readonly group: Group;
	readonly label: string;
	readonly rows: readonly Row[];
	/** Said under the heading while the group is open and has no rows. */
	readonly empty?: string;
	readonly machines: Machines;
	readonly waiting: Waiting;
	readonly now: number;
};

/** One group under its heading: its fold, its count, and its session rows. */
function GroupBlock({ model, root, group, label, rows, empty, machines, waiting, now }: GroupBlockProps) {
	const id = useId();
	const [chosen, setChosen] = usePageSlot(Folds, `${root} ${group}`);
	const open = chosen ?? STARTS_OPEN.has(group);
	return (
		<SideNavigation.Root aria-labelledby={id} className={styles.groupRoot} data-threads-group={group}>
			<SideNavigation.Group aria-labelledby={id} className={styles.group} role="group">
				<SideNavigation.GroupLabel className={styles.groupLabel} id={id}>
					<button aria-expanded={open} className={styles.fold} onClick={() => setChosen(!open)} type="button">
						<KeyboardArrowDownIcon className={styles.chevron} />
						<span className={styles.groupName}>{label}</span>
						<span className={styles.count} data-threads-count="">
							{rows.length}
						</span>
					</button>
				</SideNavigation.GroupLabel>
				{open && rows.length > 0 ? (
					<SideNavigation.List className={styles.groupList}>
						{rows.map((row) => (
							<SessionItem
								asks={waiting.has(row.row)}
								group={group}
								key={row.row}
								machines={machines}
								model={model}
								now={now}
								row={row}
							/>
						))}
					</SideNavigation.List>
				) : null}
				{open && rows.length === 0 && empty !== undefined ? <p className={styles.empty}>{empty}</p> : null}
			</SideNavigation.Group>
		</SideNavigation.Root>
	);
}

/** One session's item: its two-line row (`session-row.tsx`) on a rail row of the coding app's own. */
function SessionItem({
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
	return (
		<SideNavigation.Item data-threads-item={row.row}>
			<SessionRow asks={asks} group={group} machines={machines} model={model} now={now} row={row} />
		</SideNavigation.Item>
	);
}

/** The Archived group: the archived sessions below the root, folded by default; a click restores one and opens it. */
function ArchivedBlock({ root, archived }: { readonly root: WorkspaceId; readonly archived: ArchivedHold }) {
	const { t } = useMessages(messages);
	const id = useId();
	const [chosen, setChosen] = usePageSlot(Folds, `${root} archived`);
	const open = chosen ?? false;
	const rows = archived.kind === "ready" ? archived.rows.filter((row) => row.kind === SessionWorkspace.name) : [];
	if (archived.kind === "loading" || (archived.kind === "ready" && rows.length === 0)) return null;
	return (
		<SideNavigation.Root aria-labelledby={id} className={styles.groupRoot} data-threads-group="archived">
			<SideNavigation.Group aria-labelledby={id} className={styles.group} role="group">
				<SideNavigation.GroupLabel className={styles.groupLabel} id={id}>
					<button aria-expanded={open} className={styles.fold} onClick={() => setChosen(!open)} type="button">
						<KeyboardArrowDownIcon className={styles.chevron} />
						<span className={styles.groupName}>{t("archived")}</span>
						<span className={styles.count} data-threads-count="">
							{rows.length}
						</span>
					</button>
				</SideNavigation.GroupLabel>
				{open ? (
					archived.kind === "unavailable" ? (
						<p className={styles.empty}>{t("unavailable")}</p>
					) : archived.kind === "failed" ? (
						<ErrorLine text={archived.error} />
					) : (
						<>
							<SideNavigation.List className={styles.groupList}>
								{rows.map((row) => (
									<ArchivedItem key={row.workspace} row={row} />
								))}
							</SideNavigation.List>
							{archived.moreAfter ? <MoreButton label={t("more")} more={archived.more} /> : null}
						</>
					)
				) : null}
			</SideNavigation.Group>
		</SideNavigation.Root>
	);
}

/**
 * An archived session: a press restores it and opens it, where its place gives Move; a plain row otherwise. A refusal
 * says its words under the row.
 */
function ArchivedItem({ row }: { readonly row: ArchivedRow }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const place = useWorkspace(row.parent, NO_READ);
	const held = place.kind === "ready" ? place.held : undefined;
	const action = useAction(held);
	const move = held?.can.move;
	if (move === undefined) {
		return (
			<SideNavigation.Item data-threads-archived-item={row.workspace}>
				<span className={styles.archivedName}>{row.name}</span>
			</SideNavigation.Item>
		);
	}
	const restoreAndOpen = async (ctx: Context) => {
		await move.archiveWorkspace({ workspace: row.workspace, archived: false }, ctx);
		links.open({ kind: "workspace", workspace: row.workspace });
	};
	return (
		<SideNavigation.Item data-threads-archived-item={row.workspace}>
			<Button
				aria-description={t("restore")}
				className={styles.archivedRow}
				hierarchy="tertiary"
				onClick={() => {
					void action.run(restoreAndOpen);
				}}
			>
				<span className={styles.archivedName}>{row.name}</span>
				<span className={styles.archivedHint}>{t("restore")}</span>
			</Button>
			<ErrorLine text={action.error} />
		</SideNavigation.Item>
	);
}
