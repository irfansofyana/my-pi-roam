// The look in a page of a real browser on a real Pi: its font, the row below the message box, and a session's row in the
// Threads rail when the look is on.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { targetPath } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";

function Page() {
	return <PageView current page={usePageView()} />;
}

/** The owner's page on a new session: in the project Shop, which works in `/tmp`, or in no project. */
async function chat(inProject: boolean): Promise<ComponentPage> {
	const page = await componentPage({
		as: "owner",
		address: async ({ pi, person }, things) => {
			const by = { kind: "person", person } as const;
			const place = { kind: Project.name, name: "Shop", workspace: pi, input: { folder: "/tmp" }, by };
			const path: WorkspaceId[] = inProject ? [pi, await things.makeWorkspace(place)] : [pi];
			const made = { kind: SessionWorkspace.name, name: "Chat", workspace: path.at(-1)!, input: {}, by };
			const session = await things.makeWorkspace(made);
			return targetPath([...path, session], { kind: "workspace", workspace: session });
		},
	});
	page.render(<Page />);
	return page;
}

const words = (name: string) => document.querySelector(`[data-look-${name}]`)?.textContent;

describe("the row below the message box", () => {
	it("says the folder and the machine a project's session works in", async () => {
		await chat(true);
		await waitFor(() => assert.equal(words("folder"), "tmp"));
		await waitFor(() => assert.equal(words("machine"), "This device"));
	});

	it("says a chat in no project works in a scratch folder, not that folder's id", async () => {
		await chat(false);
		await waitFor(() => assert.equal(words("folder"), "Scratch folder"));
	});
});

it("sets the page in its own font", async () => {
	const page = await chat(true);
	await page.loaded();
	assert.match(getComputedStyle(document.querySelector("[data-look-where]")!).fontFamily, /Inter Look/);
	assert.ok(document.fonts.check('1em "Inter Look"'));
});
