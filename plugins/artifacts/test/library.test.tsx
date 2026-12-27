// The library on page stand-ins: every page of the place it opens in, with its place, its revision count and its last
// save, and a title search that narrows it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { PageKind } from "../contract.ts";
import { LibraryPage } from "../library.tsx";
import artifactsWeb from "../web.tsx";

const pi = ids.workspace("pi");
const week = ids.thing("p1", PageKind);
const board = ids.thing("p2", PageKind);
const NOW = 1_800_000_000_000 as EpochMs;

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
					{ thing: week, kind: PageKind.name, name: "Week", ticks: ["read", "write"] },
					{ thing: board, kind: PageKind.name, name: "Sprint board", ticks: ["read", "write"] },
				],
			},
			serve: [
				standIn(PageKind, ({ thing }) => ({
					readSource: async () => ({ source: "<h1>Page</h1>", version: 2 }),
					stats: async () => ({
						versions: thing === week ? 3 : 1,
						savedAt: NOW,
						savedBy: "anna",
						share: thing === week ? { on: true, slug: "abcdefghijkl", pin: "latest" } : { on: false },
					}),
					revisions: async () => [],
					restore: async ({ version }) => ({ version }),
					writeSource: async () => ({ version: 2 }),
					publish: async () => ({ slug: "abcdefghijkl" }),
					unpublish: async () => null,
					shareState: async () => ({ on: false }),
				})),
			],
			builtIns: ["things", "coding", "transcript", "preferences"],
			facets: [{ name: "artifacts", facet: artifactsWeb }],
			address: `/w/${pi}`,
		},
		context,
	);
	// The library component itself; its app address is checked live on the Pi (see docs/artifacts-phases.md).
	standIns.render(<LibraryPage root={pi} path={[]} focus={null} route={undefined as never} />);
});

afterEach(() => standIns.close(context));

describe("the library", () => {
	it("lists every page with its place, its revision count and its last save", async () => {
		await standIns.screen.findByText("Week");
		await standIns.screen.findByText("Sprint board");
		await waitFor(() => assert.match(row("Week")?.textContent ?? "", /Global · v3 · now/));
		assert.match(row("Sprint board")?.textContent ?? "", /Global · v1 · now/);
		assert.match(row("Week")?.textContent ?? "", /shared/);
		assert.equal(standIns.errors.length, 0);
	});

	it("narrows the list to a title search", async () => {
		await standIns.screen.findByText("Sprint board");
		await standIns.user.type(standIns.screen.getByLabelText("Search titles"), "week");
		await waitFor(() => assert.equal(row("Sprint board"), undefined));
		assert.ok(row("Week") !== undefined, "Week stays");
		assert.equal(standIns.errors.length, 0);
	});
});

/** The library's row whose name is `name`. */
function row(name: string): Element | undefined {
	return [...document.querySelectorAll("[data-artifacts-library-row]")].find(
		(element) => element.textContent?.startsWith(name) === true,
	);
}
