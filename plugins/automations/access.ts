// What an automation may do: never more than whoever set it last (`actsAs`), judged when it is set and again at each
// run, by the things layer's own answers for that person or those agents.

import {
	type Caller,
	type Ctx,
	callerKeyOf,
	forbidden,
	isChordError,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { Settings } from "./contract.ts";
import { messages } from "./messages.ts";

/** Where an automation lives, as its runs need it. */
export type Home = {
	readonly workspace: WorkspaceId;
	readonly session: SessionId | undefined;
	readonly sessionsIn: WorkspaceId;
};

/** A live workspace's own id, kind, name and parent; `undefined` when archived or gone. */
export async function placeNow(workspace: WorkspaceId, root: Ctx<PiRoamPrincipal>) {
	try {
		const held = await root.get(Workspace, { workspace });
		try {
			const { workspace: id, kind, name, parent } = held.info.value;
			return { workspace: id, kind, name, parent };
		} finally {
			held.release();
		}
	} catch (error) {
		if (isChordError(error, "forbidden")) return undefined;
		throw error;
	}
}

/** The home of an automation living in `workspace`, read as the server in `root`. */
export async function homeOf(workspace: WorkspaceId, root: Ctx<PiRoamPrincipal>): Promise<Home> {
	const place = await placeNow(workspace, root);
	const at = place?.workspace ?? workspace;
	if (place?.kind !== SessionWorkspace.name) return { workspace: at, session: undefined, sessionsIn: at };
	return { workspace: at, session: sessionOf(at), sessionsIn: place.parent ?? at };
}

/** Refuses unless `caller` may do what `settings` asks of an automation living in `workspace`. */
export async function checkRights(
	workspace: WorkspaceId,
	settings: Pick<Settings, "target">,
	caller: Caller,
	root: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const home = await homeOf(workspace, root);
	if (settings.target.mode === "existing_session" && settings.target.session !== "") {
		await checkWake(settings.target.session as SessionId, caller, root);
	} else if (settings.target.mode === "existing_session" && home.session !== undefined) {
		await checkWake(home.session, caller, root);
	} else {
		await checkMakes(home.sessionsIn, caller, root);
	}
}

/** Refuses unless `caller` may make sessions in `workspace`. */
export async function checkMakes(workspace: WorkspaceId, caller: Caller, root: Ctx<PiRoamPrincipal>): Promise<void> {
	if (caller.kind === "server") return;
	const things = await root.get(Things, {});
	const answer = await things.answerOf({ workspace, thing: workspace, callerKey: callerKeyOf(caller) }, root);
	if (answer?.makes?.includes(SessionWorkspace.name) === true) return;
	throw forbidden(
		caller.kind === "agent"
			? `automations: your session's agents may not make sessions in ${workspace}`
			: `automations: they may not make sessions in ${workspace}`,
		{ message: messages.message("noSessionsHere") },
	);
}

/** Refuses unless `caller` may send to session `session`: a person with Send, or those agents themselves. */
export async function checkWake(session: SessionId, caller: Caller, root: Ctx<PiRoamPrincipal>): Promise<void> {
	if (caller.kind === "server") return;
	if (caller.kind === "agent") {
		if (caller.session === session) return;
		throw forbidden("automations: a session's agents wake only their own session", {
			message: messages.message("noWake"),
		});
	}
	const access = await root.get(SessionAccess, { session, callerKey: callerKeyOf(caller) });
	try {
		const answer = await until(access.answer, (now) => now !== undefined, root);
		if (answer?.ticks.includes("send") === true) return;
	} finally {
		access.release();
	}
	throw forbidden(`automations: they may not send to session ${session}`, { message: messages.message("noWake") });
}

/** `caller` as a make's source; the server makes as a plugin. */
export function sourceOf(caller: Caller, plugin: string): Caller {
	return caller.kind === "server" ? ({ kind: "plugin", plugin: plugin as never } as never) : caller;
}
