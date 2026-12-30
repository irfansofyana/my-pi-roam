// A form an agent of a new session asks, raised in the test's process as its worker would.

import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type RequestId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, caseServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { Form, type FormSpec } from "../contract.ts";

/** Has an agent of a new session in `workspace` ask `form`; answers the ask. */
export async function askedWith(workspace: WorkspaceId, person: PersonId, form: FormSpec): Promise<RequestId> {
	const { host } = caseServer();
	const things = await thingsStore(host, context);
	const by = { kind: "person", person } as const;
	const row = await things.makeWorkspace(
		{ kind: SessionWorkspace.name, name: "Chat", workspace, input: {}, by },
		context,
	);
	return agentAsks(host, sessionOf(row), Form, { input: form, why: "A test." }, context);
}
