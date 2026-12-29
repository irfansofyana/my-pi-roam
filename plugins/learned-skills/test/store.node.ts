// The skills store Pi starts with, and drafts in it as an agent would leave them, written in the test's process.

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
	type Skill,
	type SkillChange,
	SkillDraft,
	type SkillInput,
	type SkillPropose,
	type SkillRejection,
	type SkillsId,
	SkillsKind,
} from "../contract.ts";

/** The store of `pi`, with `drafts` waiting in it. */
export async function storeWith(pi: WorkspaceId, drafts: readonly SkillInput[]): Promise<ThingId> {
	return caseServer().host.root(async (root) => {
		const things = await root.get(ThingsList, { workspace: pi, kind: SkillsKind.name, from: "" });
		const { rows } = await until(things.list, (list) => list.rows.length > 0, root);
		const { thing } = rows[0]!;
		const store = await root.get(SkillsKind.contract, { workspace: pi, thing: thing as never });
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
		readonly propose?: Static<typeof SkillPropose>;
		readonly maxActive?: number;
		readonly add?: SkillInput;
	} = {},
): Promise<{
	readonly active: readonly Skill[];
	readonly pending: readonly Skill[];
	readonly rejected: readonly SkillRejection[];
	readonly change?: SkillChange;
}> {
	return caseServer().host.root(async (root) => {
		const store = await root.get(SkillsKind.contract, { workspace: pi, thing: thing as never });
		if (act.approve !== undefined) await store.approve!({ skill: act.approve }, root);
		if (act.maxActive !== undefined) await store.configure!({ maxActive: act.maxActive }, root);
		if (act.add !== undefined) await store.add!(act.add, root);
		const change = act.propose === undefined ? undefined : (await store.propose!(act.propose, root)).change;
		return {
			active: store.active!.value,
			pending: store.pending!.value,
			rejected: store.rejected!.value,
			...(change === undefined ? {} : { change }),
		};
	}, context);
}

/** Has an agent of a new session in `pi` ask a person to review `skill` of `store`; answers the ask and the session. */
export async function askedFor(
	pi: WorkspaceId,
	person: PersonId,
	store: ThingId,
	skill: Skill,
	change?: SkillChange,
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
		store: store as SkillsId,
		workspace: row,
		skill: change?.id ?? skill.id,
		name: skill.name,
		description: skill.description,
		...(change === undefined ? {} : { change: change.kind }),
	};
	return { request: await agentAsks(host, session, SkillDraft, { input, why: "A test." }, context), session };
}
