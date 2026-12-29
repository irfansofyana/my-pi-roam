// The memory store Pi starts with, and drafts in it as an agent would leave them, written in the test's process.

import {
	BACKGROUND_CONTEXT as context,
	type ThingId,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import { type MemoryAdd, MemoryKind } from "../contract.ts";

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
