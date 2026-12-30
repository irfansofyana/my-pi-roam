// A diff read for the page: names, kinds, line numbers on both sides, and the side-by-side pairs.

import assert from "node:assert/strict";
import { it } from "node:test";
import { readPatch, sideRows, spanOf } from "../patch.ts";

const PATCH = `diff --git a/src/a b.ts b/src/a b.ts
index 1..2 100644
--- a/src/a b.ts\t
+++ b/src/a b.ts\t
@@ -10,4 +10,5 @@ function rate() {
 same
--- not a header
-two
+one
+two
+three
 end
\\ No newline at end of file
diff --git a/old.ts b/new.ts
similarity index 90%
rename from old.ts
rename to new.ts
diff --git a/gone.ts b/gone.ts
deleted file mode 100644
--- a/gone.ts
+++ /dev/null
@@ -1 +0,0 @@
-bye
diff --git a/logo.png b/logo.png
new file mode 100644
Binary files /dev/null and b/logo.png differ
`;

it("reads each file's name, what happened to it, and its lines' numbers on both sides", () => {
	const files = readPatch(PATCH);
	assert.deepEqual(
		[...files.values()].map((file) => [file.path, file.change, file.from]),
		[
			["src/a b.ts", "edited", undefined],
			["new.ts", "renamed", "old.ts"],
			["gone.ts", "deleted", undefined],
			["logo.png", "added", undefined],
		],
	);
	assert.deepEqual(
		files.get("src/a b.ts")!.lines.map((line) => [line.kind, line.old, line.new, line.text]),
		[
			["hunk", 10, 10, "function rate() {"],
			["same", 10, 10, "same"],
			["del", 11, undefined, "-- not a header"],
			["del", 12, undefined, "two"],
			["add", undefined, 11, "one"],
			["add", undefined, 12, "two"],
			["add", undefined, 13, "three"],
			["same", 13, 14, "end"],
		],
	);
	assert.equal(readPatch("").size, 0);
});

it("pairs removals with the additions that took their place", () => {
	const { lines } = readPatch(PATCH).get("src/a b.ts")!;
	assert.deepEqual(
		sideRows(lines).map(({ left, right }) => [left, right]),
		[
			[0, 0],
			[1, 1],
			[2, 4],
			[3, 5],
			[undefined, 6],
			[7, 7],
		],
	);
});

it("calls lines by their numbers now, and removed ones by those they had", () => {
	const lines = [
		{ kind: "hunk", text: "", old: 4, new: 4 },
		{ kind: "same", text: "a", old: 4, new: 4 },
		{ kind: "del", text: "b", old: 5 },
		{ kind: "del", text: "c", old: 6 },
		{ kind: "add", text: "d", new: 5 },
	] as const;
	assert.deepEqual(spanOf(lines, 0, 1), { side: "new", from: 4, line: 4 });
	assert.deepEqual(spanOf(lines, 4, 1), { side: "new", from: 4, line: 5 }, "either way round");
	assert.deepEqual(spanOf(lines, 1, 3), { side: "old", from: 5, line: 6 }, "only removed lines changed there");
	assert.equal(spanOf(lines, 0, 0), undefined);
});
