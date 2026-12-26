// The Todos panel on page stand-ins: heading counts and labels, the parked four-row budget (blocked, in progress
// with its Progress note, pending), the icons (check, loading circle, warning, hollow circle), collapse and clear
// controls, "from earlier" and "agent idle", and the folded all-completed card.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { TodoStep } from "../contract.ts";
import { TodosPanel } from "../todos-card.tsx";

let page: PageStandIns;
beforeEach(async () => {
	page = await pageStandIns({ as: { person: ids.person("anna"), name: "Anna", owner: true }, address: "/" }, context);
});
afterEach(async () => {
	await page.close(context);
});

const STEPS: readonly TodoStep[] = [
	{ text: "Read the code", status: "completed" },
	{ text: "Update the card", status: "in_progress", note: "Tightening the layout" },
	{ text: "Fix the tests", status: "blocked", note: "waiting on the API" },
	{ text: "Write docs", status: "pending" },
	{ text: "Ship it", status: "pending" },
];

describe("the Todos panel", () => {
	it("shows the heading and at most three rows, prioritizing blocked, in progress and pending steps", async () => {
		let cleared = 0;
		page.render(
			<TodosPanel
				busy
				canClear
				onClear={() => {
					cleared++;
				}}
				onToggle={() => {}}
				open
				stale={false}
				steps={STEPS}
			/>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-todos-card]") !== null));
		assert.match(
			document.querySelector("[data-todos-toggle]")?.textContent ?? "",
			/Todos · 1\/5 completed · 1 blocked/,
		);
		const rows = Array.from(document.querySelectorAll("[data-todos-step]"));
		assert.deepEqual(
			rows.map((row) => row.getAttribute("data-todos-step")),
			["blocked", "in_progress", "pending"],
		);
		assert.match(rows[0]?.textContent ?? "", /Fix the tests · waiting on the API/);
		assert.match(rows[1]?.textContent ?? "", /Update the card/);
		assert.match(rows[2]?.textContent ?? "", /Write docs/);
		assert.equal(rows[0]?.querySelector("svg") !== null, true, "a warning mark on the blocked step");
		assert.equal(
			rows[1]?.querySelector('[role="img"] span') !== null,
			true,
			"a loading circle on the step in progress",
		);
		assert.equal(rows[2]?.querySelector("svg") === null, true, "a hollow circle on a pending step");
		const clear = document.querySelector("[aria-label='Clear todos']");
		assert.ok(clear !== null);
		await page.user.click(clear!);
		assert.equal(cleared, 1);
		assert.equal(page.errors.length, 0);
	});

	it("shows an in-progress step's note as a Progress line, and folds when closed or all completed", async () => {
		const steps: readonly TodoStep[] = [
			{ text: "Read the code", status: "completed" },
			{ text: "Read the tests", status: "completed" },
			{ text: "Update the card", status: "in_progress", note: "Tightening the layout" },
			{ text: "Write docs", status: "pending" },
		];
		page.render(<TodosPanel busy onToggle={() => {}} open stale={false} steps={steps} />);
		await waitFor(() =>
			assert.match(document.querySelector("[data-todos-card]")?.textContent ?? "", /Todos · 2\/4 completed/),
		);
		assert.match(
			document.querySelector("[data-todos-progress]")?.textContent ?? "",
			/Progress: Tightening the layout/,
		);
		assert.deepEqual(
			Array.from(document.querySelectorAll("[data-todos-step]")).map((row) => row.getAttribute("data-todos-step")),
			["in_progress", "pending"],
		);
	});

	it("shows agent idle when an unfinished step is left after the run", async () => {
		page.render(
			<TodosPanel
				busy={false}
				onToggle={() => {}}
				open
				stale={false}
				steps={[{ text: "A", status: "in_progress" }]}
			/>,
		);
		await page.screen.findByText(/Todos · 0\/1 completed · agent idle/);
	});

	it("marks a list from an earlier run as from earlier", async () => {
		page.render(<TodosPanel busy onToggle={() => {}} open stale steps={[{ text: "A", status: "pending" }]} />);
		await page.screen.findByText(/Todos · 0\/1 completed · from earlier/);
	});

	it("folds an all-completed list to its heading with a check", async () => {
		page.render(
			<TodosPanel
				busy={false}
				onToggle={() => {}}
				open
				stale={false}
				steps={[{ text: "A", status: "completed" }]}
			/>,
		);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-todos-card]")?.getAttribute("data-todos-card"), "done"),
		);
		assert.match(document.querySelector("[data-todos-heading]")?.textContent ?? "", /Todos · 1\/1 completed/);
		assert.equal(document.querySelector("[data-todos-list]"), null);
		assert.equal(document.querySelector("[data-todos-toggle]"), null);
		assert.ok(document.querySelector("[data-todos-card] svg") !== null);
	});
});
