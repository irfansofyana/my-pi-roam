// The steward's brief: what a board session is told when it wakes, in the words an agent acts on.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { type Card, FIRST_STATUSES } from "../contract.ts";
import { isIdle, isQuiet, QUIET_MS, stewardBrief, stewardNeeds } from "../rules.ts";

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
					session: ids.session("agent"),
					progressAt: (NOW - QUIET_MS - 60_000) as EpochMs,
				}),
				card({ id: "c3", number: 3, title: "Ready to land", status: "review" }),
				card({ id: "c4", number: 4, title: "Just started", status: "backlog" }),
			],
			NOW,
			true,
		);
		assert.match(brief, /Board 42 needs you\./);
		assert.match(brief, /Failed: .*\n- #1 Broke the build \(c1\) — git failed/);
		assert.match(brief, /Quiet: .*\n- #2 Went silent \(c2\)/);
		assert.match(brief, /To review: .*\n- #3 Ready to land \(c3\)/);
		assert.doesNotMatch(brief, /Just started/, "a calm card is not in the brief");
		assert.match(brief, /`start`, `land`, `comment`/);
	});

	it("leaves landing to a person where agents may not land", () => {
		const cards = [card({ id: "c3", number: 3, title: "Ready to land", status: "review" })];
		const brief = stewardBrief(42, FIRST_STATUSES, cards, NOW, false);
		assert.match(brief, /a person lands these/);
		assert.doesNotMatch(brief, /`land`/);
	});

	it("finds nothing when the board is calm", () => {
		const needs = stewardNeeds([card({ id: "c1", title: "Fine" })], FIRST_STATUSES, NOW);
		assert.equal(needs.failed.length + needs.quiet.length + needs.review.length, 0);
	});
});

describe("quiet and idle cards", () => {
	const old = (NOW - QUIET_MS - 60_000) as EpochMs;

	it("calls a card quiet only while an agent is on it, and idle when none is", () => {
		const held = card({ id: "c1", status: "working", session: ids.session("agent"), progressAt: old });
		assert.equal(isQuiet(held, FIRST_STATUSES, NOW), true);
		assert.equal(isIdle(held, FIRST_STATUSES), false);
		// Stopped: its last line is as old, but there is nobody to wait for.
		const stopped = card({ id: "c1", status: "working", session: null, progress: "Stopped", progressAt: old });
		assert.equal(isQuiet(stopped, FIRST_STATUSES, NOW), false);
		assert.equal(isIdle(stopped, FIRST_STATUSES), true);
		assert.equal(isIdle(card({ id: "c1", status: "backlog" }), FIRST_STATUSES), false);
	});
});
