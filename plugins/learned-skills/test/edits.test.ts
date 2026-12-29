// Edits replayed on a body, and the lines two bodies differ in.
import assert from "node:assert/strict";
import { it } from "node:test";
import { applyEdits, diffLines } from "../edits.ts";

const shown = (was: string, now: string, context?: number) =>
	diffLines(was, now, context).map(({ kind, text }) => `${{ same: " ", was: "-", now: "+", gap: "~" }[kind]}${text}`);

it("replays edits in order, and refuses one whose text is gone or there twice", () => {
	assert.equal(
		applyEdits("a b", [
			{ oldText: "a", newText: "c" },
			{ oldText: "c b", newText: "d" },
		]),
		"d",
	);
	assert.equal(applyEdits("a b", [{ oldText: "x", newText: "c" }]), undefined);
	assert.equal(applyEdits("a a", [{ oldText: "a", newText: "c" }]), undefined);
	assert.equal(applyEdits("a", [{ oldText: "a", newText: "$&" }]), "$&", "the new text is taken as it is");
});

it("shows the changed lines with their neighbours, a gap for the rest", () => {
	assert.deepEqual(shown("1\n2\n3\n4\n5\n6", "1\n2\n3\n4\nfive\n6", 1), ["~", " 4", "-5", "+five", " 6"]);
	assert.deepEqual(shown("a\nb\nc", "a\nc", 1), [" a", "-b", " c"]);
	assert.deepEqual(shown("a", "a\nb", 1), [" a", "+b"]);
	assert.deepEqual(shown("x\nk\ny", "p\nk\nq"), ["-x", "+p", " k", "-y", "+q"]);
});
