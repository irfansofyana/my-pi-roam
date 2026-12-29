// The learned skills store's Settings in a page of a real browser on a real Pi: a draft as it is written, and approved.

import assert from "node:assert/strict";
import { it } from "node:test";
import { targetPath } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { storeWith } from "./store.node.ts";

function Page() {
	return <PageView current page={usePageView()} />;
}

const BODY = "1. Build it.\n2. Deploy it.";

it("shows a draft's instructions with their lines, and lists the skill when approved", async () => {
	const page = await componentPage({
		as: "owner",
		address: async ({ pi }) => {
			const thing = await storeWith(pi, [{ name: "deploy-staging", description: "Deploy to staging.", body: BODY }]);
			return targetPath([pi], { kind: "thing", workspace: pi, thing }, { kind: "settings" });
		},
	});
	page.render(<Page />);
	const one = (name: string) => document.querySelector(`[data-${name}]`);
	await waitFor(() => assert.ok(one("skills-pending")));
	assert.equal(one("skill-name")!.textContent, "deploy-staging");
	assert.equal(one("skill-body")!.textContent, BODY);
	assert.equal(getComputedStyle(one("skill-body")!).whiteSpace, "pre-wrap");
	assert.ok(one("skills-active-none"));
	await page.user.click(one("skill-approve")!);
	await waitFor(() => assert.ok(one("skill")));
	assert.ok(one("skills-pending-none"));
	assert.equal(one("skill-body"), null);
	assert.match(one("skills-settings")!.textContent!, /1 of 30 used/);
});
