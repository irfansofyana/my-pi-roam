// Finding what a reader presses in a rendered Markdown page in its source: a task's line, a word's place.

import assert from "node:assert/strict";
import { it } from "node:test";
import { placeOf, taskLine } from "../markdown-source.ts";
import { ticked } from "../task-line.ts";

const PLAN = [
	"# Plan",
	"- [ ] one",
	"",
	"```",
	"- [ ] shown as code",
	"```",
	"",
	"1. [x] two",
	"   - [ ] nested",
	"",
	"> - [ ] quoted",
	"- plain [ ] text",
].join("\n");

it("finds each task's line as the renderer counts them, past a code block that looks like one", () => {
	assert.deepEqual(
		[0, 1, 2, 3, 4].map((index) => taskLine(PLAN, index)?.line),
		[1, 7, 8, 10, undefined],
	);
});

it("ticks and unticks a task where it stands, and changes nothing else", () => {
	const nested = taskLine(PLAN, 2)!;
	const done = ticked(PLAN, nested, true)!;
	assert.equal(done, PLAN.replace("- [ ] nested", "- [x] nested"));
	assert.equal(ticked(done, nested, false), PLAN);
	assert.equal(ticked(done, nested, true), done, "ticked by both: once");
});

it("follows a task that moved, and refuses one that is gone or can't be told apart", () => {
	const at = taskLine("- [ ] a\n- [ ] b", 1)!;
	assert.equal(ticked("# New\n\n- [ ] a\n- [ ] b", at, true), "# New\n\n- [ ] a\n- [x] b");
	assert.equal(ticked("- [ ] a", at, true), undefined);
	assert.equal(ticked("- [ ] b\n\nx\n- [ ] b", at, true), undefined);
});

it("places a reader by the words before them, past marks, links and words written otherwise", () => {
	const source = "# The plan\n\nSee [the docs](https://a.example/the/plan) and **ship** it.\n\nThen rest.";
	const after = (words: string) => source.slice(placeOf(source, words.split(" ")));
	assert.equal(after("The plan See the docs and ship"), "** it.\n\nThen rest.");
	assert.equal(after("The plan See the docs and ship it. ©odd Th"), "en rest.");
	assert.equal(placeOf(source, []), 0);
});
