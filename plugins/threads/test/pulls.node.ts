// A session's pull request as its worker would have found it, written into the store in the test's process.

import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import { PullStore } from "../pulls-server.ts";

export async function foundPull(session: SessionId, url: string): Promise<void> {
	await caseServer().host.root(async (root) => {
		const store = await root.get(PullStore, {});
		try {
			await store.add({ session, urls: [url], machine: "test" as MachineId }, root);
		} finally {
			store.release();
		}
	}, context);
}
