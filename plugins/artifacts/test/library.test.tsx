// The library in a page of a real browser on a real Pi: every page it can reach, with its place, its revision count, who
// saved it and when, and its share badge; Pi Roam's own documents, widgets and canvases beside them, each opening in its
// own view; a title search and a type filter that narrow it; and the rail's compact form with the same rows and no New.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { PageKind } from "../contract.ts";
import { LibraryPage, LibraryRows } from "../library.tsx";
import { choose } from "./choose.ts";
import { saved } from "./revisions.ts";

/** The owner's page over a Pi with two pages: Week, saved three times and shared, and Sprint board, as it was made. */
async function library(): Promise<ComponentPage> {
	const page = await componentPage({ as: "owner" });
	const by = { kind: "person", person: page.person } as const;
	const input = { source: "<h1>One</h1>" };
	const week = await page.things.make({ kind: PageKind.name, name: "Week", workspace: page.pi, input, by });
	await page.things.make({ kind: PageKind.name, name: "Sprint board", workspace: page.pi, input, by });
	const website = { kind: Project.name, name: "Website", workspace: page.pi, input: { folder: "/tmp" }, by };
	await page.things.makeWorkspace(website);
	await saved(page, { workspace: page.pi, thing: week }, ["<h1>Two</h1>", "<h1>Three</h1>"], true);
	return page;
}

/** Mounts the library's own page. Its app address is checked live on the Pi (see docs/artifacts-phases.md). */
function mountLibrary(page: ComponentPage) {
	page.render(<LibraryPage focus={null} path={[]} root={page.pi} route={undefined as never} />);
}

/** Mounts the library in the shape the coding rail draws. */
function mountRail(page: ComponentPage) {
	page.render(<LibraryRows compact under={page.pi} />);
}

describe("the library", () => {
	it("lists every page with its place, its revision count, who saved it and when, and its share badge", async () => {
		const page = await library();
		mountLibrary(page);
		await page.screen.findByText("Week");
		await page.screen.findByText("Sprint board");
		await waitFor(() =>
			assert.match(row("Week")?.textContent ?? "", new RegExp(`Global · v3 · ${page.name} · now · shared`)),
		);
		assert.match(row("Sprint board")?.textContent ?? "", /Global · v1 · now/);
		assert.doesNotMatch(row("Sprint board")?.textContent ?? "", /shared/);
	});

	it("says which rows are HTML and which are Markdown", async () => {
		const page = await library();
		const by = { kind: "person", person: page.person } as const;
		const input = { source: "# Notes" };
		await page.things.make({ kind: PageKind.name, name: "Notes", workspace: page.pi, input, by });
		mountLibrary(page);
		const format = (name: string) => row(name)?.querySelector<HTMLElement>("[data-artifacts-format]")?.dataset;
		await waitFor(() => assert.equal(format("Notes")?.artifactsFormat, "markdown"));
		await waitFor(() => assert.equal(format("Sprint board")?.artifactsFormat, "html"));
	});

	it("lists documents, widgets and canvases too, each linked to its own view, and filters by type", async () => {
		const page = await library();
		const by = { kind: "person", person: page.person } as const;
		const at = { workspace: page.pi, by };
		await page.things.make({ kind: DocumentKind.name, name: "Plan", input: { markdown: "# Plan" }, ...at });
		await page.things.make({ kind: WidgetKind.name, name: "Counter", input: { html: "<p>1</p>" }, ...at });
		await page.things.make({ kind: BoardKind.name, name: "Sketch", input: {}, ...at });
		mountLibrary(page);
		await page.screen.findByText("Week");
		const typeOf = (name: string) => row(name)?.getAttribute("data-artifacts-type");
		await waitFor(() =>
			assert.deepEqual(["Plan", "Counter", "Sketch", "Week"].map(typeOf), ["document", "widget", "canvas", "page"]),
		);
		assert.match(row("Plan")?.textContent ?? "", /Global · now/);
		const hrefs = ["Plan", "Counter", "Sketch", "Week"].map((name) => row(name)?.getAttribute("href"));
		assert.equal(new Set(hrefs).size, 4, "each row has an address of its own");
		assert.ok(hrefs.every((href) => href?.startsWith("/")));
		const filter = page.screen.getByLabelText("Show") as HTMLSelectElement;
		choose(filter, "document");
		await waitFor(() => assert.equal(row("Week"), undefined));
		assert.ok(row("Plan") !== undefined && row("Sketch") === undefined, "documents only");
	});

	it("offers a document, a canvas or an artifact page under New, and makes the picked one", async () => {
		const page = await library();
		mountLibrary(page);
		await page.screen.findByText("Week");
		await page.user.click(await page.screen.findByRole("button", { name: "New" }));
		const items = await page.screen.findAllByRole("menuitem");
		assert.deepEqual(
			items.map((item) => item.textContent),
			["Document", "Canvas", "Artifact page (versions, share link)"],
		);
		await page.user.click(items[0]!);
		await waitFor(() => assert.equal(row("Untitled document")?.getAttribute("data-artifacts-type"), "document"));
	});

	it("narrows the list to a title search", async () => {
		const page = await library();
		mountLibrary(page);
		await page.screen.findByText("Sprint board");
		await page.user.type(page.screen.getByLabelText("Search titles"), "week");
		await waitFor(() => assert.equal(row("Sprint board"), undefined));
		assert.ok(row("Week") !== undefined, "Week stays");
	});

	it("names where New saves apart from the list's filter, and asks only when there is a choice", async () => {
		const page = await library();
		mountLibrary(page);
		await page.screen.findByText("Sprint board");
		const saveTo = (await page.screen.findByLabelText("Save to")) as HTMLSelectElement;
		assert.deepEqual(
			[...saveTo.options].map((option) => option.textContent),
			["Global", "Team", "Website"],
		);
		choose(saveTo, [...saveTo.options].find((option) => option.textContent === "Website")!.value);
		assert.ok(row("Week") !== undefined && row("Sprint board") !== undefined, "it narrows nothing");
		const filter = page.screen.getByLabelText("Show from") as HTMLSelectElement;
		assert.deepEqual(
			[...filter.options].map((option) => option.textContent),
			["Every place", "Global"],
		);
	});

	it("draws the rail's form with the same rows, its search, and no New control", async () => {
		const page = await library();
		mountRail(page);
		await page.screen.findByText("Sprint board");
		assert.ok(row("Week") !== undefined, "the rail lists the same rows");
		assert.equal(document.querySelector("[data-artifacts-new]"), null);
		assert.ok(document.querySelector("[data-artifacts-search]") !== null, "the rail searches too");
	});
});

/** The library's row whose name is `name`. */
function row(name: string): Element | undefined {
	return [...document.querySelectorAll("[data-artifacts-library-row]")].find(
		(element) => element.textContent?.startsWith(name) === true,
	);
}
