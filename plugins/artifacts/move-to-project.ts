// Move to project: a page living in a session goes to the session's project, by the reader's own roles, so the
// project's other sessions see it. An agent mostly can't put it there itself: its role is in its session alone.

import { type Context, Locate, NOT_ASKED, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { useHeld, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import type { PageId } from "./contract.ts";

/** The move a page's header offers: the project's name, and the move itself. */
export type ToProject = { readonly name: string; readonly move: (ctx: Context) => Promise<unknown> };

const LOCATED = ["located"] as const;
const INFO = ["info"] as const;
const NO_READ = [] as const;

/**
 * Moving `page`, seen from `at`, to the project `at` is in; `undefined` where it lives elsewhere already, there is no
 * project, the page wouldn't show in `at` afterwards, or the reader may not (what a thing's Move in the app asks).
 */
export function useToProject(at: WorkspaceId, page: PageId): ToProject | undefined {
	const where = useHeld(
		Locate,
		useMemo(() => ({ ...NOT_ASKED, workspace: at, thing: page }), [at, page]),
		LOCATED,
	);
	const located = where.kind === "ready" ? where.held.data.located : undefined;
	const lives = located?.kind === "ready" && located.placement === "here" ? located : undefined;
	const row = lives?.row;
	const project = lives?.path.findLast((step) => step.kind === Project.name && step.workspace !== at);
	const movable = row !== undefined && !row.fixed && row.kept === null && row.shares && row.places;
	const here = useWorkspace(movable && project?.present === true ? at : undefined, INFO);
	const there = useWorkspace(movable && project?.present === true ? project.workspace : undefined, NO_READ);
	const info = here.kind === "ready" ? here.held.data.info : undefined;
	if (project === undefined || here.kind !== "ready" || there.kind !== "ready") return undefined;
	const into = there.held.can.move;
	if (info?.present !== true || !info.showsThings || here.held.can.move === undefined || into === undefined)
		return undefined;
	return { name: project.name, move: (ctx) => into.moveThing({ thing: page, from: at }, ctx) };
}
