// What a session's title is made of: Pi Roam's first-message name, the model's excerpt, and the model's answer cleaned.

import assert from "node:assert/strict";
import { it } from "node:test";
import { nameFrom } from "../../../node_modules/@earendil-works/pi-roam/plugins/sessions/naming.ts";
import { firstMessageName, titleExcerpt, titleFrom, titleInstructions } from "../title.ts";

it("makes the same first-message name as Pi Roam", () => {
	for (const said of [
		"",
		"  \n ",
		"Fix the login bug on Safari",
		"Two\n\nlines\tand\u0000 a NUL",
		`${"a ".repeat(80)}end`,
		`${"a".repeat(99)}😀 after`,
		`${"b".repeat(99)} c`,
	])
		assert.equal(firstMessageName(said), nameFrom(said));
});

it("cleans the model's answer to one short title", () => {
	assert.equal(titleFrom("Fix login on Safari"), "Fix login on Safari");
	assert.equal(titleFrom('\n"Fix login on Safari."\nBecause …'), "Fix login on Safari");
	assert.equal(titleFrom("**Title:** Rapikan footer toko"), "Rapikan footer toko");
	assert.equal(titleFrom("# Upgrade Node.js"), "Upgrade Node.js");
	assert.equal(titleFrom("<think>\nWhat is it?\n</think>\nTax rule per line"), "Tax rule per line");
	const long = titleFrom("Move the tax rule out of the cart and into its own module with tests")!;
	assert.ok(long.length <= 60, long);
	assert.equal(long, "Move the tax rule out of the cart and into its own module…");
});

it("takes no title from an empty answer or one that says it is too early", () => {
	for (const answer of ["", "  \n", "NONE", "none.", '"NONE"']) assert.equal(titleFrom(answer), undefined);
});

it("lets the model wait only while a run may still say more, and cuts long messages", () => {
	assert.match(titleInstructions(true), /NONE/);
	assert.doesNotMatch(titleInstructions(false), /NONE/);
	const excerpt = titleExcerpt({ asked: ["x".repeat(5_000)], answered: "" });
	assert.ok(excerpt.length < 1_600);
	assert.doesNotMatch(excerpt, /<agent>/);
});
