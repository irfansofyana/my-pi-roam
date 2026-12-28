// The steward's brief: what a board session is told when it wakes, in the words an agent acts on.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { type Card, FIRST_STATUSES } from "../contract.ts";
import { QUIET_MS, stewardBrief, stewardNeeds } from "../rules.ts";

const NOW = 1_800_000_000_000;

function card(overrides: Partial<Card> & { id: string }): Card {
	return {
		number: 1,
		title: overrides.id,
		description: "",
		status: "backlog",
		order: 1024,
		labels: [],
		blockedBy: [],
		archived: false,
		author: { kind: "person", id: "p1", name: "Ann" },
		createdAt: NOW as EpochMs,
		updatedAt: NOW as EpochMs,
		worker: "agent",
		responsible: null,
		session: null,
		branch: "",
		worktree: "",
		baseCommit: "",
		job: null,
		problem: null,
		progress: "",
		progressAt: null,
		autoStart: false,
		comments: [],
		...overrides,
	} as Card;
}

describe("the steward's brief", () => {
	it("names a failure, a silenced agent and work to land, each with what to do", () => {
		const brief = stewardBrief(
			42,
			FIRST_STATUSES,
			[
				card({ id: "c1", number: 1, title: "Broke the build", problem: "git failed" }),
				card({
					id: "c2",
					number: 2,
					title: "Went silent",
					status: "working",
					progress: "Reading",
					progressAt: (NOW - QUIET_MS - 60_000) as EpochMs,
				}),
				card({ id: "c3", number: 3, title: "Ready to land", status: "review" }),
				card({ id: "c4", number: 4, title: "Just started", status: "backlog" }),
			],
			NOW,
		);
		assert.match(brief, /Board 42 needs you\./);
		assert.match(brief, /Failed: .*\n- #1 Broke the build \(c1\) — git failed/);
		assert.match(brief, /Quiet: .*\n- #2 Went silent \(c2\)/);
		assert.match(brief, /To review: .*\n- #3 Ready to land \(c3\)/);
		assert.doesNotMatch(brief, /Just started/, "a calm card is not in the brief");
		assert.match(brief, /`start`, `land`, `comment`/);
	});

	it("finds nothing when the board is calm", () => {
		const needs = stewardNeeds([card({ id: "c1", title: "Fine" })], FIRST_STATUSES, NOW);
		assert.equal(needs.failed.length + needs.quiet.length + needs.review.length, 0);
	});
});
