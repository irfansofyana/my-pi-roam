// A page's own page on page stand-ins: it draws the newest source with its version and title, offers Download, and
// restores an earlier revision from its picker.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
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

function Page() {
	return <PageView current page={usePageView()} />;
}

let standIns: PageStandIns;
let rows: Revision[];
let restored: number[];

beforeEach(async () => {
	rows = [
		{ version: 2, writtenAt: NOW, author: "anna", source: "<h1>Week two</h1>" },
		{ version: 1, writtenAt: NOW, author: "anna", source: "<h1>Week one</h1>" },
	];
	restored = [];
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
				standIn(PageKind, () => ({
					readSource: async () => ({ source: rows[0]!.source, version: rows[0]!.version }),
					stats: async () => ({
						versions: rows.length,
						savedAt: NOW,
						savedBy: "anna",
						share: { on: false, slug: undefined, pin: undefined },
					}),
					revisions: async () => rows,
					restore: async ({ version }) => {
						restored.push(version);
						const old = rows.find((row) => row.version === version)!;
						const next = { ...old, version: rows[0]!.version + 1 };
						rows = [next, ...rows];
						return { version: next.version };
					},
					writeSource: async ({ source }) => {
						const next = { version: rows[0]!.version + 1, writtenAt: NOW, author: "anna", source };
						rows = [next, ...rows];
						return { version: next.version };
					},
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
		await waitFor(() => assert.ok(document.querySelector("[data-artifacts-page-versions]") !== null));
		assert.match(document.querySelector("[data-artifacts-page]")?.textContent ?? "", /v2/);
		assert.ok(document.querySelector("[data-artifacts-page-download]") !== null, "Download is offered");
		assert.equal(standIns.errors.length, 0);
	});

	it("restores an earlier revision from its picker and redraws on the new version", async () => {
		await standIns.screen.findByText("Week");
		const picker = await standIns.screen.findByLabelText("Version");
		await standIns.user.selectOptions(picker, "1");
		await waitFor(() => assert.deepEqual(restored, [1]));
		await waitFor(() => assert.match(document.querySelector("[data-artifacts-page]")?.textContent ?? "", /v3/));
		assert.equal(standIns.errors.length, 0);
	});
});
