// The form of an agent's ask to keep a memory draft, in a page of a real browser on a real Pi: approved and rejected
// where it is asked by the person's own Review, one settled in Settings meanwhile, and one the reader may not review.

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

const one = (name: string) => document.querySelector<HTMLElement>(`[data-memory-draft-${name}]`);

/** The card asking for one draft of `text`; `as`: the reader's role. */
async function card(text: string, as: "owner" | "editor" = "owner") {
	const page = await componentPage({ as });
	const { pi, team, person } = page;
	const store = await storeWith(pi, [{ text, target: "user", type: "preference" }]);
	const draft = (await storeNow(pi, store)).pending[0]!;
	const { request } = await askedFor(as === "owner" ? pi : team, person, store, draft);
	page.render(<Ask request={request} />);
	return { page, pi, store, entry: draft.id };
}

it("approves the draft, and says so", async () => {
	const { page, pi, store } = await card("Prefers short answers.");
	await waitFor(() => assert.ok(one("approve")));
	assert.match(document.body.textContent!, /Prefers short answers\./);
	assert.equal(one("target")!.textContent, "User profile · Preference");
	assert.equal(one("text"), null, "a short text shows once");
	await page.user.click(one("approve")!);
	await waitFor(() => assert.equal(one("outcome")?.textContent, "Approved."));
	const now = await storeNow(pi, store);
	assert.deepEqual(
		now.entries.map((entry) => entry.text),
		["Prefers short answers."],
	);
	assert.equal(now.pending.length, 0);
});

it("rejects the draft, showing a long one whole", async () => {
	const long = "word ".repeat(60).trim();
	const { page, pi, store } = await card(long);
	await waitFor(() => assert.equal(one("text")?.textContent, long));
	await page.user.click(one("reject")!);
	await page.user.type(one("reason")!, "Not true.");
	await page.user.click(one("reject-confirm")!);
	await waitFor(() => assert.equal(one("outcome")?.textContent, "Rejected."));
	const now = await storeNow(pi, store);
	assert.equal(now.entries.length + now.pending.length, 0);
	assert.equal(now.rejected[0]!.reason, "Not true.");
});

it("says a draft approved in Settings meanwhile was, and Done closes the card", async () => {
	const { page, pi, store, entry } = await card("Uses tabs.");
	await waitFor(() => assert.ok(one("approve")));
	await storeNow(pi, store, { approve: entry });
	await waitFor(() => assert.equal(one("over")?.textContent, "This draft was already approved."));
	assert.equal(one("approve"), null);
	await page.user.click(one("done")!);
	await waitFor(() => assert.equal(one("outcome")?.textContent, "Approved."));
});

it("offers no Approve to someone without Review on the store", async () => {
	await card("Uses tabs.", "editor");
	await waitFor(() => assert.ok(one("dismiss")));
	assert.equal(one("approve"), null);
	assert.equal(one("reject"), null);
});

/** The ask to change the saved entry "Uses tabs." to `text`, or to delete it. */
async function changeOf(text?: string) {
	const page = await componentPage({ as: "owner" });
	const { pi, person } = page;
	const store = await storeWith(pi, [{ text: "Uses tabs." }]);
	const { id } = (await storeNow(pi, store)).pending[0]!;
	await storeNow(pi, store, { approve: id });
	const { change, entries } = await storeNow(pi, store, {
		propose: { entry: id, ...(text === undefined ? {} : { text }) },
	});
	const { request } = await askedFor(pi, person, store, entries[0]!, change);
	page.render(<Ask request={request} />);
	await waitFor(() => assert.ok(one("approve")));
	return { page, pi, store, id };
}

const words = (name: string) => document.querySelector(`[data-memory-change-${name}]`)?.textContent;

it("shows a change as what goes and what comes, and makes it when approved", async () => {
	const { page, pi, store } = await changeOf("Uses spaces.");
	assert.deepEqual([words("was"), words("now")], ["Uses tabs.", "Uses spaces."]);
	await page.user.click(one("approve")!);
	await waitFor(() => assert.equal(one("outcome")?.textContent, "Approved."));
	assert.equal((await storeNow(pi, store)).entries[0]!.text, "Uses spaces.");
});

it("asks to delete in so many words, and keeps the entry when told to", async () => {
	const { page, pi, store } = await changeOf();
	assert.match(document.body.textContent!, /Delete: Uses tabs\./);
	assert.deepEqual([one("approve")!.textContent, one("reject")!.textContent], ["Delete", "Keep"]);
	await page.user.click(one("reject")!);
	await page.user.click(one("reject-confirm")!);
	await waitFor(() => assert.equal(one("outcome")?.textContent, "Rejected."));
	const now = await storeNow(pi, store);
	assert.equal(now.entries.length, 1);
	assert.equal(now.rejected[0]!.kind, "remove");
});

it("can't approve a change to an entry that changed since", async () => {
	const { pi, store, id } = await changeOf("Uses spaces.");
	await storeNow(pi, store, { patch: { entry: id, text: "Uses tabs in Go." } });
	await waitFor(() => assert.ok(one("stale")));
	assert.equal((one("approve") as HTMLButtonElement).disabled, true);
});
