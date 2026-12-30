// The way back from the Automations app to the coding app, in a real Chromium on a real Pi. Needs a Chromium
// (`npm run test:browser`).

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type OpenedPage, openPage, owner } from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const skip = process.env.PI_ROAM_BROWSER_TESTS === "1" ? false : "needs a Chromium: npm run test:browser";

let p: OpenedPage;
before(async () => {
	if (skip !== false) return;
	p = await openPage({ plugins: [ROOT], as: owner, viewport: { width: 1500, height: 900, phone: false } }, context);
});
after(async () => {
	await p?.close(context);
});

it("goes back to the coding app from the Automations app", { skip, timeout: 60_000 }, async () => {
	await p.open("/?app=automations.app");
	await p.browser.wait("document.querySelector('[data-automations-page]') !== null");
	await p.browser.click("[data-automations-to-coding]");
	await p.browser.wait(
		"document.querySelector('[data-automations-page]') === null && !location.search.includes('automations.app')",
	);
	assert.deepEqual(p.browser.errors, []);
});
