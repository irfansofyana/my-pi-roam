// The Todos card's counts: completed, blocked and in-progress steps.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isStaleList, lastInputAt, todoCounts } from "../todos.ts";

describe("todo counts", () => {
	it("counts completed, blocked, in-progress and total steps", () => {
		assert.deepEqual(
			todoCounts([
				{ text: "a", status: "completed" },
				{ text: "b", status: "blocked", note: "waiting" },
				{ text: "c", status: "in_progress" },
				{ text: "d", status: "pending" },
			]),
			{ completed: 1, blocked: 1, total: 4, inProgress: true },
		);
	});

	it("treats a list written before the newest input as stale", () => {
		assert.equal(isStaleList(1_000, 2_000), true);
		assert.equal(isStaleList(3_000, 2_000), false);
		assert.equal(isStaleList(1_000, undefined), false);
	});

	it("finds the newest input's time, skipping compaction summaries and resets", () => {
		const entry = (kind: string, role: string, timestamp: number) => ({
			kind,
			model: [{ role, timestamp }],
		});
		const view = {
			entries: [
				entry("pi.harness.input", "user", 1_000),
				entry("pi.compaction", "user", 1_100),
				entry("pi.assistant", "assistant", 1_200),
				entry("pi.reset", "user", 1_300),
				entry("pi.assistant", "assistant", 1_400),
			],
		};
		assert.equal(lastInputAt(view), 1_000);
		assert.equal(lastInputAt({ entries: [entry("pi.compaction", "user", 1_100)] }), undefined);
		assert.equal(lastInputAt(null), undefined);
	});
});
