// A page's own page in a real browser on a real Pi: its newest version and title, Download, an older version shown from
// its picker without changing the page, then restored, and its sharing. What runs inside the frame: `browser.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { PageKind, PageView } from "../contract.ts";
import { choose } from "./choose.ts";
import { saved } from "./revisions.ts";

/** An editor's page on Week, which has two versions. */
async function week(): Promise<ComponentPage> {
	const page = await componentPage();
	const thing = await page.make(PageKind, { name: "Week", input: { source: "<h1>Week one</h1>" } });
	await saved(page, { workspace: page.team, thing }, ["<h1>Week two</h1>"]);
	page.show(thing, PageView);
	return page;
}

/** What the page asked of `method`, in order. */
const asked = (page: ComponentPage, method: string) =>
	page.calls.log.filter((call) => call.method === method).map((call) => call.args[0] as Record<string, unknown>);

/** The element `selector` names, there now. */
function found(selector: string): HTMLElement {
	const element = document.querySelector<HTMLElement>(selector);
	assert.ok(element !== null, selector);
	return element;
}

/** The field an HTML page's source is typed in, while it is. */
const editor = () => document.querySelector<HTMLTextAreaElement>("[data-artifacts-editor]");

/** Presses the header's control `name` once it can be pressed. */
async function press(page: ComponentPage, name: string): Promise<void> {
	const button = await waitFor(() => {
		const control = found(`[data-artifacts-${name}]`);
		assert.ok(!control.matches(":disabled, [aria-disabled=true]"), name);
		return control;
	});
	await page.user.click(button);
}

/** Opens the page's source and types `words` at its end. */
async function typeHtml(page: ComponentPage, words: string): Promise<void> {
	await press(page, "edit");
	const field = await waitFor(() => {
		const open = editor();
		assert.ok(open !== null);
		return open;
	});
	await page.user.click(field);
	await page.user.keyboard(`{Control>}{End}{/Control}${words}`);
	await waitFor(() => assert.ok(editor()?.value.endsWith(words)));
}

describe("the page's own page", () => {
	it("draws the newest source with its version, its title and a Download", async () => {
		const page = await week();
		await page.screen.findByText("Week");
		await waitFor(() => assert.ok(document.querySelector("[data-artifacts-versions]") !== null));
		assert.match(document.querySelector("[data-artifacts-page]")?.textContent ?? "", /v2/);
		await page.user.click(document.querySelector("[data-artifacts-menu]")!);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-artifacts-download]") !== null, "Download is offered"),
		);
		assert.equal(document.querySelector("[data-artifacts-to-project]"), null, "no project, no Move to project");
	});

	it("goes back to the library from its header", async () => {
		const page = await week();
		const back = () => document.querySelector<HTMLButtonElement>("[data-artifacts-to-library]");
		await waitFor(() => assert.ok(back()?.matches(":not(:disabled, [aria-disabled=true])")));
		await page.user.click(back()!);
		await waitFor(() => assert.match(location.href, /app=artifacts\.library/));
	});

	it("keeps HTML being typed when its page is left, and asks before Cancel drops it", async () => {
		const page = await componentPage();
		const input = { source: "<h1>One</h1>" };
		const thing = await page.make(PageKind, { name: "Week", input });
		const other = await page.make(PageKind, { name: "Other", input });
		page.show(thing, PageView);
		await typeHtml(page, "<p>mine</p>");
		page.show(other, PageView);
		await page.screen.findByText("Other");
		await waitFor(() => assert.equal(editor(), null, "another page has no draft"));
		page.show(thing, PageView);
		await waitFor(() => assert.equal(editor()?.value, "<h1>One</h1><p>mine</p>"));
		await press(page, "cancel");
		await page.user.click(await waitFor(() => found("[data-things-confirm-cancel]")));
		assert.equal(editor()?.value, "<h1>One</h1><p>mine</p>", "asked, and kept");
		await press(page, "cancel");
		await page.user.click(await waitFor(() => found("[data-things-confirm-go]")));
		await waitFor(() => assert.equal(editor(), null));
		assert.deepEqual(asked(page, "writeSource"), []);
	});

	it("says when someone saved meanwhile, and then saves on top of theirs", async () => {
		const page = await componentPage();
		const thing = await page.make(PageKind, { name: "Week", input: { source: "<h1>One</h1>" } });
		page.show(thing, PageView);
		await typeHtml(page, "<p>mine</p>");
		await saved(page, { workspace: page.team, thing }, ["<h1>Theirs</h1>"]);
		await waitFor(() => assert.match(found("[data-artifacts-moved-on]").textContent ?? "", /Version 2/));
		assert.equal(editor()?.value, "<h1>One</h1><p>mine</p>");
		await press(page, "done");
		await waitFor(() => assert.equal(editor(), null));
		assert.deepEqual(asked(page, "writeSource"), [{ source: "<h1>One</h1><p>mine</p>", expectedVersion: 2 }]);
		await waitFor(() => assert.match(document.querySelector("[data-artifacts-page]")?.textContent ?? "", /v3/));
	});

	it("is renamed by a press on its name, or left as it was by Escape", async () => {
		const page = await componentPage({ as: "owner" });
		const thing = await page.make(PageKind, { name: "Week", input: { source: "<h1>One</h1>" } });
		page.show(thing, PageView);
		await page.user.click(await waitFor(() => found("[data-artifacts-title]")));
		await page.user.keyboard("No{Escape}");
		await page.screen.findByText("Week");
		await page.user.click(found("[data-artifacts-title]"));
		await page.user.keyboard("Month{Enter}");
		await waitFor(() => assert.equal(found("[data-artifacts-title]").textContent, "Month"));
	});

	it("shows an earlier version from its picker, changing nothing, then restores it as the newest", async () => {
		const page = await week();
		await page.screen.findByText("Week");
		const picker = await page.screen.findByLabelText("Version");
		choose(picker, "1");
		await waitFor(() => assert.equal(asked(page, "frame").at(-1)?.version, 1));
		assert.deepEqual(asked(page, "restore"), [], "looking restores nothing");
		await page.user.click(await waitFor(() => document.querySelector("[data-artifacts-restore]")!));
		await waitFor(() => assert.deepEqual(asked(page, "restore"), [{ version: 1 }]));
		await waitFor(() => assert.match(document.querySelector("[data-artifacts-page]")?.textContent ?? "", /v3/));
		await waitFor(() => assert.equal(asked(page, "frame").at(-1)?.version, 3));
	});

	it("shares by a link to the page alone, pins it to a version, and stops", async () => {
		const page = await week();
		await page.screen.findByText("Week");
		// By the keyboard: the page's frame is another process, which takes a click where it stood a moment before.
		const press = async (name: string) => {
			const button = await waitFor(() => {
				const found = document.querySelector<HTMLElement>(`[data-artifacts-${name}]`);
				assert.ok(found !== null && !found.matches(":disabled, [aria-disabled=true]"), name);
				return found;
			});
			button.focus();
			await page.user.keyboard("{Enter}");
		};
		await press("sharing");
		await press("publish");
		const link = await waitFor(() => {
			const found = document.querySelector<HTMLInputElement>("[data-artifacts-share-link]");
			assert.ok(found?.value);
			return found.value;
		});
		assert.match(link, /\/-\/[^/?]+\?app=artifacts\.shared$/);
		const pin = document.querySelector<HTMLSelectElement>("[data-artifacts-share-pin]")!;
		await waitFor(() => assert.ok(!pin.disabled));
		choose(pin, "1");
		await waitFor(() => assert.equal(asked(page, "publish").at(-1)?.pin, "1"));
		await waitFor(() => assert.ok(!pin.disabled, "the pin is saved"));
		await press("unpublish");
		await waitFor(() => assert.ok(document.querySelector("[data-artifacts-share=off]")));
	});
});
