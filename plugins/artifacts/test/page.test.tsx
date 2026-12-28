// A page's own page on page stand-ins: its newest version and title, Download, and an older version shown from its
// picker without changing the page, then restored. The frame itself needs a real browser (`browser.test.ts`).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInValue,
	standIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { PageKind, PageView as PageViewId } from "../contract.ts";
import artifactsWeb from "../web.tsx";

const pi = ids.workspace("pi");
const page = ids.thing("p1", PageKind);
const NOW = 1_800_000_000_000 as EpochMs;

type Revision = {
	readonly version: number;
	readonly writtenAt: EpochMs;
	readonly author: string;
	readonly source: string;
};

/** What a list of revisions carries. */
const listed = ({ version, writtenAt, author }: Revision) => ({ version, writtenAt, author });

function Page() {
	return <PageView current page={usePageView()} />;
}

let standIns: PageStandIns;
let rows: Revision[];
let restored: number[];
let framed: number[];
let now: StandInValue<{ format: "html" | "markdown"; version: number }>;

beforeEach(async () => {
	rows = [
		{ version: 2, writtenAt: NOW, author: "anna", source: "<h1>Week two</h1>" },
		{ version: 1, writtenAt: NOW, author: "anna", source: "<h1>Week one</h1>" },
	];
	restored = [];
	framed = [];
	now = standInValue<{ format: "html" | "markdown"; version: number }>({ format: "html", version: 2 });
	standIns = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: page, kind: PageKind.name, name: "Week", ticks: ["read", "write"] }],
			},
			serve: [
				standIn(PageKind, ({ self }) => ({
					now: () => now.watch(self),
					readSource: async () => ({ source: rows[0]!.source, version: rows[0]!.version, format: "html" }),
					stats: async () => ({
						versions: rows.length,
						savedAt: NOW,
						savedBy: "anna",
						share: { on: false, slug: undefined, pin: undefined },
					}),
					revisions: async () => rows.map(listed),
					restore: async ({ version }) => {
						restored.push(version);
						const old = rows.find((row) => row.version === version)!;
						const next = { ...old, version: rows[0]!.version + 1 };
						rows = [next, ...rows];
						now.set({ format: "html", version: next.version });
						return { version: next.version };
					},
					writeSource: async ({ source }) => {
						const next = { version: rows[0]!.version + 1, writtenAt: NOW, author: "anna", source };
						rows = [next, ...rows];
						now.set({ format: "html", version: next.version });
						return { version: next.version };
					},
					frame: async ({ version = rows[0]!.version }) => {
						framed.push(version);
						return { version, url: "about:blank" };
					},
					edit: async () => ({ version: rows[0]!.version }),
					tick: async () => null,
					keep: async () => ({ version: rows[0]!.version }),
					// An HTML page's shared text is never opened.
					text: () => constant(undefined as never),
					textOpen: async () => assert.fail("textOpen"),
					textEdit: async () => assert.fail("textEdit"),
					textSelect: async () => assert.fail("textSelect"),
					textCursors: () => self.events(),
					publish: async () => ({ slug: "abcdefghijkl" }),
					unpublish: async () => null,
					shareState: async () => ({ on: false, slug: undefined, pin: undefined }),
				})),
			],
			builtIns: ["things", "coding", "transcript", "preferences"],
			facets: [{ name: "artifacts", facet: artifactsWeb }],
			address: `/w/${pi}/t/${page}?view=${PageViewId}`,
		},
		context,
	);
	standIns.render(<Page />);
});

afterEach(() => standIns.close(context));

describe("the page's own page", () => {
	it("draws the newest source with its version, its title and a Download", async () => {
		await standIns.screen.findByText("Week");
		await waitFor(() => assert.ok(document.querySelector("[data-artifacts-versions]") !== null));
		assert.match(document.querySelector("[data-artifacts-page]")?.textContent ?? "", /v2/);
		assert.ok(document.querySelector("[data-artifacts-download]") !== null, "Download is offered");
		assert.equal(standIns.errors.length, 0);
	});

	it("shows an earlier version from its picker, changing nothing, then restores it as the newest", async () => {
		await standIns.screen.findByText("Week");
		const picker = await standIns.screen.findByLabelText("Version");
		await standIns.user.selectOptions(picker, "1");
		await waitFor(() => assert.equal(framed.at(-1), 1));
		assert.deepEqual(restored, [], "looking restores nothing");
		await standIns.user.click(await waitFor(() => document.querySelector("[data-artifacts-restore]")!));
		await waitFor(() => assert.deepEqual(restored, [1]));
		await waitFor(() => assert.match(document.querySelector("[data-artifacts-page]")?.textContent ?? "", /v3/));
		await waitFor(() => assert.equal(framed.at(-1), 3));
		assert.equal(standIns.errors.length, 0);
	});
});
