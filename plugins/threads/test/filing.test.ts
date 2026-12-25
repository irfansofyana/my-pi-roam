// The filing writes: each action writes its marks in order, `Filed` first, and a settle clears the snooze and the pin.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, type EpochMs } from "@earendil-works/pi-roam/v1";
import { FailedBefore, Filed, FiledAt, PinMark, SnoozedUntil } from "../contract.ts";
import { giveBack, type SetMark, settle, snooze } from "../filing.ts";

/** A stand-in for `MyMarks.set` that records each call. */
function recorder(): {
	readonly calls: { workspace: string; row: string; mark: string; value: unknown }[];
	readonly set: SetMark;
} {
	const calls: { workspace: string; row: string; mark: string; value: unknown }[] = [];
	const set: SetMark = async (args) => {
		calls.push({ ...args });
	};
	return { calls, set };
}

const SESSION = "session-1" as never;
const value = (calls: readonly { mark: string; value: unknown }[], name: string) =>
	calls.find((call) => call.mark === name)?.value;

describe("filing a session", () => {
	it("snoozes with the failure it already has and the time it wakes", async () => {
		const { calls, set } = recorder();
		await snooze(set, SESSION, true, 1234, ctx);
		assert.equal(calls.length, 4);
		assert.equal(calls[0]?.mark, FailedBefore.name);
		assert.equal(value(calls, FailedBefore.name), true);
		assert.equal(value(calls, Filed.name), "snoozed");
		assert.equal(typeof value(calls, FiledAt.name), "number");
		assert.equal(value(calls, SnoozedUntil.name), 1234);
		for (const call of calls)
			assert.deepEqual({ workspace: call.workspace, row: call.row }, { workspace: SESSION, row: SESSION });
	});

	it("settles after its newest message and clears the snooze and the pin", async () => {
		const { calls, set } = recorder();
		const touchedAt = (Date.now() + 60_000) as EpochMs;
		await settle(set, SESSION, { marks: {}, attention: "none", touchedAt }, ctx);
		assert.equal(value(calls, Filed.name), "settled");
		assert.equal(value(calls, FiledAt.name), touchedAt);
		assert.equal(value(calls, SnoozedUntil.name), 0);
		assert.equal(value(calls, PinMark.name), false);
	});

	it("gives it back to the Inbox at the time it returned", async () => {
		const { calls, set } = recorder();
		await giveBack(set, SESSION, 999, ctx);
		assert.equal(value(calls, Filed.name), "returned");
		assert.equal(value(calls, FiledAt.name), 999);
		assert.equal(value(calls, SnoozedUntil.name), 0);
	});
});
