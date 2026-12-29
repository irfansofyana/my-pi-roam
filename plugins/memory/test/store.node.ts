// The memory store Pi starts with, and drafts in it as an agent would leave them, written in the test's process.

import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type RequestId,
	type SessionId,
	type Static,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, caseServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import {
	type MemoryAdd,
	type MemoryChange,
	MemoryDraft,
	type MemoryEntry,
	type MemoryId,
	MemoryKind,
	type MemoryPatch,
	type MemoryPropose,
	type MemoryRejection,
} from "../contract.ts";

/** The store of `pi`, with `drafts` waiting in it. */
export async function storeWith(pi: WorkspaceId, drafts: readonly MemoryAdd[]): Promise<ThingId> {
	return caseServer().host.root(async (root) => {
		const things = await root.get(ThingsList, { workspace: pi, kind: MemoryKind.name, from: "" });
		const { rows } = await until(things.list, (list) => list.rows.length > 0, root);
		const { thing } = rows[0]!;
		const store = await root.get(MemoryKind.contract, { workspace: pi, thing: thing as never });
		for (const draft of drafts) await store.stage!(draft, root);
		return thing;
	}, context);
}

/** What `store` of `pi` holds now, after `act` ran on it as the server. */
export async function storeNow(
	pi: WorkspaceId,
	thing: ThingId,
	act: {
		readonly approve?: string;
		readonly propose?: Static<typeof MemoryPropose>;
		readonly patch?: MemoryPatch;
	} = {},
): Promise<{
	readonly entries: readonly MemoryEntry[];
	readonly pending: readonly MemoryEntry[];
	readonly rejected: readonly MemoryRejection[];
	readonly change?: MemoryChange;
}> {
	return caseServer().host.root(async (root) => {
		const store = await root.get(MemoryKind.contract, { workspace: pi, thing: thing as never });
		if (act.approve !== undefined) await store.approve!({ entry: act.approve }, root);
		const change = act.propose === undefined ? undefined : (await store.propose!(act.propose, root)).change;
		if (act.patch !== undefined) await store.patch!(act.patch, root);
		return {
			entries: store.entries!.value,
			pending: store.pending!.value,
			rejected: store.rejected!.value,
			...(change === undefined ? {} : { change }),
		};
	}, context);
}

/** Has an agent of a new session in `pi` ask a person to review `entry` of `store`; answers the ask and the session. */
export async function askedFor(
	pi: WorkspaceId,
	person: PersonId,
	store: ThingId,
	entry: MemoryEntry,
	change?: MemoryChange,
): Promise<{ readonly request: RequestId; readonly session: SessionId }> {
	const { host } = caseServer();
	const things = await thingsStore(host, context);
	const row = await things.makeWorkspace(
		{
			kind: SessionWorkspace.name,
			name: "Chat",
			workspace: pi,
			input: {},
			by: { kind: "person", person },
		},
		context,
	);
	const session = sessionOf(row);
	const input = {
		store: store as MemoryId,
		workspace: row,
		entry: change?.id ?? entry.id,
		text: change?.text ?? entry.text,
		...(change === undefined ? {} : { change: change.kind }),
	};
	return { request: await agentAsks(host, session, MemoryDraft, { input, why: "A test." }, context), session };
}
