// A memory store's Settings in a page of a real browser on a real Pi: its drafts, its entries and what they take.

import assert from "node:assert/strict";
import { it } from "node:test";
import { targetPath } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { storeNow, storeWith } from "./store.node.ts";

function Page() {
	return <PageView current page={usePageView()} />;
}

async function settings(texts: readonly string[]): Promise<ComponentPage> {
	const page = await componentPage({
		as: "owner",
		address: async ({ pi }) => {
			const thing = await storeWith(
				pi,
				texts.map((text) => ({ text, target: "user" as const, type: "preference" as const })),
			);
			return targetPath([pi], { kind: "thing", workspace: pi, thing }, { kind: "settings" });
		},
	});
	page.render(<Page />);
	return page;
}

const all = (name: string) => [...document.querySelectorAll(`[data-memory-${name}]`)];

it("shows a draft with whose it is and its type, and moves it to the entries when approved", async () => {
	const page = await settings(["Prefers short answers."]);
	await waitFor(() => assert.equal(all("pending").length, 1));
	assert.equal(all("entry-text")[0]!.textContent, "Prefers short answers.");
	assert.equal(all("entry-target")[0]!.textContent, "User profile · Preference");
	assert.equal(all("entries-none").length, 1);
	await page.user.click(all("approve")[0]!);
	await waitFor(() => assert.equal(all("entry").length, 1));
	assert.equal(all("pending-none").length, 1);
	assert.match(document.querySelector("[data-memory-settings]")!.textContent!, /22 of 1,375 used/);
});

it("rejects the draft whose button is pressed, and deletes an entry", async () => {
	const page = await settings(["First.", "Second."]);
	await waitFor(() => assert.equal(all("pending").length, 2));
	await page.user.click(all("pending")[0]!.querySelector("[data-memory-reject]")!);
	await waitFor(() =>
		assert.deepEqual(
			all("entry-text").map((text) => text.textContent),
			["Second."],
		),
	);
	await page.user.click(all("approve")[0]!);
	await waitFor(() => assert.equal(all("remove").length, 1));
	await page.user.click(all("remove")[0]!);
	await waitFor(() => assert.equal(all("entries-none").length, 1));
});

it("shows a proposed change with the drafts, and makes it when approved", async () => {
	const page = await componentPage({
		as: "owner",
		address: async ({ pi }) => {
			const thing = await storeWith(pi, [{ text: "Uses tabs." }]);
			const entry = (await storeNow(pi, thing)).pending[0]!.id;
			await storeNow(pi, thing, { approve: entry });
			await storeNow(pi, thing, { propose: { entry, text: "Uses spaces." } });
			return targetPath([pi], { kind: "thing", workspace: pi, thing }, { kind: "settings" });
		},
	});
	page.render(<Page />);
	await waitFor(() => assert.equal(all("change").length, 1));
	assert.equal(all("change-was")[0]!.textContent, "Uses tabs.");
	await page.user.click(all("approve")[0]!);
	await waitFor(() => assert.equal(all("entry-text")[0]!.textContent, "Uses spaces."));
	await waitFor(() => assert.equal(all("pending-none").length, 1));
});
