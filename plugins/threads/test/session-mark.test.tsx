// The Threads plugin's SessionMark replacement in a page of a real browser: a 16px accent ring while working, an 8px accent
// dot unread, an ErrorIcon failed (with its reason in the name), and an empty 16px slot idle.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { ThreadsSessionMark } from "../session-mark.tsx";

describe("the SessionMark replacement", () => {
	it("draws the ring working, the dot unread, the ErrorIcon failed, and an empty slot idle", async () => {
		const page = await componentPage();
		page.render(
			<>
				<ThreadsSessionMark status="idle" />
				<ThreadsSessionMark status="working" />
				<ThreadsSessionMark status="unread" />
				<ThreadsSessionMark reason="Exit 1" status="failed" />
			</>,
		);
		await waitFor(() => {
			const working = document.querySelector('[data-session-mark="working"]');
			assert.ok(working?.querySelector("[data-threads-mark-ring]") !== null);
			assert.equal(working?.getAttribute("aria-label"), "Working");
			const unread = document.querySelector('[data-session-mark="unread"]');
			assert.ok(unread?.querySelector("[data-threads-mark-dot]") !== null);
			assert.equal(unread?.getAttribute("aria-label"), "Unread");
			const failed = document.querySelector('[data-session-mark="failed"]');
			assert.ok(failed?.querySelector("[data-threads-mark-error] svg") !== null);
			assert.equal(failed?.getAttribute("aria-label"), "Failed: Exit 1");
			const idle = document.querySelector('[data-session-mark="idle"]');
			assert.ok(idle !== null);
			assert.equal(idle?.childElementCount, 0);
		});
	});
});
