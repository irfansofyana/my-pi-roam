// The form of an agent's ask to keep a skill draft, in a page of a real browser on a real Pi: its instructions, approved
// and rejected where it is asked, a full store refused with the ask left open, and a revision.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { askedFor, storeNow, storeWith } from "./store.node.ts";

/** The ask as the Inbox opens it: a chat's card draws the same form, but only at a real entry of a transcript. */
function Ask({ request }: { readonly request: RequestId }) {
	return <RequestSheet state={useRequest(request)} />;
}

const one = (name: string) => document.querySelector<HTMLElement>(`[data-skill-draft-${name}]`);
const BODY = "1. Build it.\n2. Deploy it.";
const DRAFT = { name: "deploy-staging", description: "Deploy to staging.", body: BODY };

/** The card asking for a draft skill, or (`revision`) for a change to it once it is active; `limit`: how many skills fit. */
async function card({ revision = false, limit }: { revision?: boolean; limit?: number } = {}) {
	const page = await componentPage({ as: "owner" });
	const { pi, person } = page;
	const store = await storeWith(pi, [DRAFT]);
	let { pending } = await storeNow(pi, store, limit === undefined ? {} : { maxActive: limit });
	if (revision) {
		const skill = pending[0]!.id;
		await storeNow(pi, store, { approve: skill });
		({ pending } = await storeNow(pi, store, { revise: { skill, oldText: "Deploy it.", newText: "Ship it." } }));
	}
	const { request } = await askedFor(pi, person, store, pending[0]!);
	page.render(<Ask request={request} />);
	await waitFor(() => assert.ok(one("approve")));
	return { page, pi, store };
}

it("shows the draft's instructions and approves it", async () => {
	const { page, pi, store } = await card();
	assert.match(document.body.textContent!, /deploy-staging: Deploy to staging\./);
	assert.equal(one("body")!.textContent, BODY);
	assert.equal(one("revision"), null);
	await page.user.click(one("approve")!);
	await waitFor(() => assert.equal(one("outcome")?.textContent, "Approved."));
	const now = await storeNow(pi, store);
	assert.deepEqual(
		now.active.map((skill) => skill.name),
		["deploy-staging"],
	);
});

it("rejects the draft", async () => {
	const { page, pi, store } = await card();
	await page.user.click(one("reject")!);
	await waitFor(() => assert.equal(one("outcome")?.textContent, "Rejected."));
	const now = await storeNow(pi, store);
	assert.equal(now.active.length + now.pending.length, 0);
});

it("shows a revision as one, and approving it changes the active skill", async () => {
	const { page, pi, store } = await card({ revision: true });
	assert.equal(one("revision")!.textContent, "Revision of an active skill");
	await page.user.click(one("approve")!);
	await waitFor(() => assert.equal(one("outcome")?.textContent, "Approved."));
	const now = await storeNow(pi, store);
	assert.equal(now.active.length, 1);
	assert.match(now.active[0]!.body, /Ship it\./);
});

it("leaves the ask open with the store's words when the store has no room", async () => {
	const { page, pi, store } = await card({ limit: 1 });
	// Another skill took the only place since the draft was made.
	await storeNow(pi, store, { add: { ...DRAFT, name: "other" } });
	await page.user.click(one("approve")!);
	await waitFor(() => assert.match(document.body.textContent!, /at most 1 active skills fit here/));
	assert.equal((await storeNow(pi, store)).pending.length, 1);
	assert.ok(one("approve"), "it can be tried again once there is room");
});
