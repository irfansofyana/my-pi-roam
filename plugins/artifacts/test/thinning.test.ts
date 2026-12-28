// Which revisions go past the bound: steps inside one author's run before anything a person would go back to.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { thinned } from "../thinning.ts";

/** Revisions by `authors`, the first one's first, a minute apart; the newest first as lists give them. */
function rows(authors: readonly string[]) {
	return authors.map((author, i) => ({ version: i + 1, writtenAt: (i * 60_000) as EpochMs, author })).reverse();
}

it("drops nothing within the bound", () => {
	assert.deepEqual(thinned(rows(["a", "a", "a"]), 3), []);
});

it("keeps what a person wrote before and between an agent's run", () => {
	const authors = ["ann", "bot", "bot", "ann", ...Array.from({ length: 18 }, () => "bot")];
	const gone = thinned(rows(authors), 20);
	assert.equal(gone.length, 2);
	for (const kept of [1, 4, 22, 21, 20, 19, 18]) assert.ok(!gone.includes(kept), `version ${kept} stays`);
});

it("keeps the revision a link is pinned to", () => {
	const authors = Array.from({ length: 21 }, () => "bot");
	const [gone] = thinned(rows(authors), 20);
	assert.ok(!thinned(rows(authors), 20, gone).includes(gone!));
});

it("keeps the first even when no two saves in a row are one author's", () => {
	const gone = thinned(rows(Array.from({ length: 21 }, (_, i) => (i % 2 === 0 ? "ann" : "bot"))), 20);
	assert.deepEqual(gone, [2]);
});
