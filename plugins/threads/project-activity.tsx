// What a folded project's row says at its end in the Projects tree: how many of its sessions need the person, failed
// or are at work, so none has to be opened to find out. An open project says nothing: its sessions' own marks do.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { useMessages, useSelection } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailRow, RailModel, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { createContext, useContext } from "react";
import { ActiveSessions } from "./contract.ts";
import { type Activity, activityCounts, nextWake, type Waiting } from "./grouping.ts";
import { messages } from "./messages.ts";
import { RAIL_SCREEN } from "./screen.ts";
import styles from "./threads.module.css";
import { useNow } from "./use-now.ts";

/** What the rail knows that a row's end isn't given: how each place stands, and which sessions wait on the person. */
export const RailActivity = createContext<
	{ readonly state: RailModel["state"]; readonly waiting: Waiting } | undefined
>(undefined);

function ProjectRowEnd({ row }: { readonly row: RailRow }) {
	const rail = useContext(RailActivity);
	if (rail === undefined || row.kind !== "workspace" || row.presence.kind !== "present") return null;
	return <FoldedProject project={row.workspace} state={rail.state} waiting={rail.waiting} />;
}

function FoldedProject({
	project,
	state,
	waiting,
}: {
	readonly project: WorkspaceId;
	readonly state: RailModel["state"];
	readonly waiting: Waiting;
}) {
	return state.useOpening(project) === "folded" ? <ProjectActivity project={project} waiting={waiting} /> : null;
}

/** The most pressing count in words, all of them in its tooltip; nothing for a quiet project. */
function ProjectActivity({ project, waiting }: { readonly project: WorkspaceId; readonly waiting: Waiting }) {
	const { t } = useMessages(messages);
	const active = useSelection(ActiveSessions, { workspace: project, ...RAIL_SCREEN });
	const rows = active.kind === "ready" ? active.rows : [];
	const now = useNow(nextWake(rows, Date.now()));
	const counts = activityCounts(rows, waiting, now);
	const said: readonly (readonly [Activity, string])[] = [
		["needs-you", t("projectNeedsYou", counts["needs-you"])],
		["failed", t("projectFailed", counts.failed)],
		["working", t("projectWorking", counts.working)],
	];
	const shown = said.filter(([activity]) => counts[activity] > 0);
	const [first] = shown;
	if (first === undefined) return null;
	return (
		<span
			className={styles.projectActivity}
			data-threads-project-activity={first[0]}
			title={shown.map(([, words]) => words).join(" · ")}
		>
			{first[1]}
		</span>
	);
}

/** A project's row in the rail: its kind's own look, with its activity at the end. */
export const PROJECT_RAIL_ROWS: readonly CodingRailRow[] = [{ kind: Project.name, line: ProjectRowEnd }];
