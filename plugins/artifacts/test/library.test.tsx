// The library on page stand-ins: every page it can reach, with its place, its revision count, who saved it and when,
// and its share badge; a title search that narrows it; and the rail's compact form with the same rows and no New.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { AllPages, PageKind } from "../contract.ts";
import { LibraryPage, LibraryRows } from "../library.tsx";
import artifactsWeb from "../web.tsx";

const pi = ids.workspace("pi");
const week = ids.thing("p1", PageKind);
const board = ids.thing("p2", PageKind);
const NOW = 1_800_000_000_000 as EpochMs;

/** A page's row facts, as its server sets them after each save. */
const facts = (version: number, shared: boolean) => ({
	touchedAt: NOW,
	summary: { version, savedBy: `person:${ids.person("anna")}`, shared },
});

/** What `LibraryPage` gets from the host around an app. */
const APP = { root: pi, path: [], focus: null, route: undefined as never } as const;

let standIns: PageStandIns;

beforeEach(async () => {
	standIns = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [
					{ thing: week, kind: PageKind.name, name: "Week", ticks: ["read", "write"], facts: facts(3, true) },
					{
						thing: board,
						kind: PageKind.name,
						name: "Sprint board",
						ticks: ["read", "write"],
						facts: facts(1, false),
					},
				],
				children: [
					{
						workspace: ids.workspace("site"),
						kind: Project.name,
						name: "Website",
						role: "admin",
						makes: [PageKind.name],
					},
				],
			},
			people: [
				{
					person: ids.person("anna"),
					name: "Anna",
					owner: true,
					machineOwner: false,
					firstRole: null,
					roleCount: 0,
				},
			],
			workspaceKinds: [Project],
			selections: [{ selection: AllPages, workspace: pi, rows: [week, board] }],
			builtIns: ["things", "coding", "transcript", "preferences"],
			facets: [{ name: "artifacts", facet: artifactsWeb }],
			address: `/w/${pi}`,
		},
		context,
	);
});

afterEach(() => standIns.close(context));

/** Mounts the library's own page. Its app address is checked live on the Pi (see docs/artifacts-phases.md). */
function mountLibrary() {
	standIns.render(<LibraryPage {...APP} />);
}

/** Mounts the library in the shape the coding rail draws. */
function mountRail() {
	standIns.render(<LibraryRows under={pi} compact />);
}

describe("the library", () => {
	it("lists every page with its place, its revision count, who saved it and when, and its share badge", async () => {
		mountLibrary();
		await standIns.screen.findByText("Week");
		await standIns.screen.findByText("Sprint board");
		await waitFor(() => assert.match(row("Week")?.textContent ?? "", /Global · v3 · Anna · now · shared/));
		assert.match(row("Sprint board")?.textContent ?? "", /Global · v1 · Anna · now/);
		assert.doesNotMatch(row("Sprint board")?.textContent ?? "", /shared/);
		assert.equal(standIns.errors.length, 0);
	});

	it("narrows the list to a title search", async () => {
		mountLibrary();
		await standIns.screen.findByText("Sprint board");
		await standIns.user.type(standIns.screen.getByLabelText("Search titles"), "week");
		await waitFor(() => assert.equal(row("Sprint board"), undefined));
		assert.ok(row("Week") !== undefined, "Week stays");
		assert.equal(standIns.errors.length, 0);
	});

	it("names where New saves apart from the list's filter, and asks only when there is a choice", async () => {
		mountLibrary();
		await standIns.screen.findByText("Sprint board");
		const saveTo = (await standIns.screen.findByLabelText("Save to")) as HTMLSelectElement;
		assert.deepEqual(
			[...saveTo.options].map((option) => option.textContent),
			["Global", "Website"],
		);
		await standIns.user.selectOptions(saveTo, "Website");
		assert.ok(row("Week") !== undefined && row("Sprint board") !== undefined, "it narrows nothing");
		const filter = standIns.screen.getByLabelText("Show pages from") as HTMLSelectElement;
		assert.deepEqual(
			[...filter.options].map((option) => option.textContent),
			["Every place", "Global"],
		);
		assert.equal(standIns.errors.length, 0);
	});

	it("draws the rail's form with the same rows, its search, and no New control", async () => {
		mountRail();
		await standIns.screen.findByText("Sprint board");
		assert.ok(row("Week") !== undefined, "the rail lists the same rows");
		assert.equal(document.querySelector("[data-artifacts-new]"), null);
		assert.ok(document.querySelector("[data-artifacts-search]") !== null, "the rail searches too");
		assert.equal(standIns.errors.length, 0);
	});
});

/** The library's row whose name is `name`. */
function row(name: string): Element | undefined {
	return [...document.querySelectorAll("[data-artifacts-library-row]")].find(
		(element) => element.textContent?.startsWith(name) === true,
	);
}
