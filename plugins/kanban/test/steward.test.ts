// The steward's brief: what a board session is told when it wakes, in the words an agent acts on.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type Card, FIRST_STATUSES } from "../contract.ts";
import {
	hasStopped,
	holdsSlot,
	isIdle,
	isQuiet,
	isRunning,
	QUIET_MS,
	REST_MS,
	stewardBrief,
	stewardNeeds,
	turnEndedOf,
	wokenBy,
} from "../rules.ts";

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
				card({
					id: "c5",
					number: 5,
					title: "Gave up",
					status: "working",
					session: ids.session("agent"),
					turnEnded: { at: NOW as EpochMs },
				}),
			],
			NOW,
			true,
		);
		assert.match(brief, /Board 42 needs you\./);
		assert.match(brief, /Failed: .*\n- #1 Broke the build \(c1\) — git failed/);
		assert.match(brief, /Quiet: .*\n- #2 Went silent \(c2\)/);
		assert.match(brief, /Stopped: .*\n- #5 Gave up \(c5\)/);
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

describe("a card whose agent ended its turn", () => {
	const working = card({
		id: "c1",
		status: "working",
		session: ids.session("agent"),
		progress: "Running",
		progressAt: (NOW - 60_000) as EpochMs,
	});
	const facts = (attention: "failed" | "needs-you" | "none" | "working", ago = 60_000, reason?: string) => ({
		touchedAt: NOW - ago,
		attention,
		summary: { reason },
	});
	const ended = (of: Card, said: ReturnType<typeof facts> | undefined) =>
		turnEndedOf(of, FIRST_STATUSES, said, NOW)?.failed ?? turnEndedOf(of, FIRST_STATUSES, said, NOW);

	it("is stopped once its session has been at rest a moment, not while it runs", () => {
		assert.deepEqual(ended(working, facts("none")), { at: NOW - 60_000 });
		assert.equal(ended(working, facts("working")), undefined);
		assert.equal(ended(working, facts("none", REST_MS / 2)), undefined, "a run may be about to start");
		assert.equal(ended(working, facts("failed", 60_000, "no model")), "no model");
		const answered = (ago: number) => ({ ...facts("none"), summary: { reason: undefined, answeredAt: NOW - ago } });
		assert.equal(ended(working, answered(REST_MS / 2)), undefined, "it answered just now, after a long run");
		assert.deepEqual(ended(working, answered(30_000)), { at: NOW - 30_000 }, "since its answer");
	});

	it("is left as it was when its session says nothing, and forgets it out of work", () => {
		const stopped = { ...working, turnEnded: { at: NOW as EpochMs } };
		assert.deepEqual(ended(stopped, undefined), { at: NOW });
		assert.equal(ended({ ...stopped, status: "review" }, facts("none")), undefined);
	});

	it("counts as no agent at work, so its place is free", () => {
		assert.deepEqual([isRunning(working, FIRST_STATUSES), holdsSlot(working, FIRST_STATUSES)], [true, true]);
		const stopped = { ...working, turnEnded: { at: NOW as EpochMs } };
		assert.equal(hasStopped(stopped, FIRST_STATUSES), true);
		assert.deepEqual([isRunning(stopped, FIRST_STATUSES), holdsSlot(stopped, FIRST_STATUSES)], [false, false]);
	});

	it("is back in work once its agent took a comment, from Review or a pull request, not once landed", () => {
		const status = (of: Card) => wokenBy(of, [of], FIRST_STATUSES, NOW as EpochMs).status;
		assert.equal(status({ ...working, status: "review" }), "working");
		assert.equal(status({ ...working, status: "done", worktree: "/tmp/w" }), "working");
		assert.equal(status({ ...working, status: "done" }), "done");
		assert.equal(status({ ...working, status: "review", session: null }), "review", "nobody to work on it");
		const stopped = { ...working, turnEnded: { at: NOW as EpochMs } };
		assert.equal(wokenBy(stopped, [stopped], FIRST_STATUSES, NOW as EpochMs).turnEnded, undefined);
	});
});
