// The Todos panel on page stand-ins: the heading counts and labels, every step in the list's own order (completed
// too, so the scrollable body can reach the first and last), its status icons, an in-progress step's Progress note,
// collapse and clear controls, "from earlier" and "agent idle", the folded all-completed heading, and a long list
// rendered whole in order.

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
	it("shows the heading and every step in order (completed too), with its status icons", async () => {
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
			["completed", "in_progress", "blocked", "pending", "pending"],
		);
		assert.match(rows[0]?.textContent ?? "", /Read the code/);
		assert.match(rows[1]?.textContent ?? "", /Update the card/);
		assert.match(rows[2]?.textContent ?? "", /Fix the tests · waiting on the API/);
		assert.match(rows[3]?.textContent ?? "", /Write docs/);
		assert.match(rows[4]?.textContent ?? "", /Ship it/);
		assert.equal(rows[0]?.querySelector("svg") !== null, true, "a check mark on the completed step");
		assert.equal(
			rows[1]?.querySelector('[role="img"] span') !== null,
			true,
			"a loading circle on the step in progress",
		);
		assert.equal(rows[2]?.querySelector("svg") !== null, true, "a warning mark on the blocked step");
		assert.equal(rows[3]?.querySelector("svg") === null, true, "a hollow circle on a pending step");
		assert.match(
			document.querySelector("[data-todos-progress]")?.textContent ?? "",
			/Progress: Tightening the layout/,
		);
		const clear = document.querySelector("[aria-label='Clear todos']");
		assert.ok(clear !== null);
		await page.user.click(clear!);
		assert.equal(cleared, 1);
		assert.equal(page.errors.length, 0);
	});

	it("shows an in-progress step's note as a Progress line under its row", async () => {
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
			["completed", "completed", "in_progress", "pending"],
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

	it("folds an all-completed list to its heading with a check, opening to the completed steps", async () => {
		let toggled = 0;
		page.render(
			<TodosPanel
				busy={false}
				onToggle={() => {
					toggled++;
				}}
				open={false}
				stale={false}
				steps={[{ text: "A", status: "completed" }]}
			/>,
		);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-todos-card]")?.getAttribute("data-todos-card"), "done"),
		);
		assert.match(document.querySelector("[data-todos-toggle]")?.textContent ?? "", /Todos · 1\/1 completed/);
		assert.equal(document.querySelector("[data-todos-list]"), null);
		const toggle = document.querySelector("[data-todos-toggle]");
		assert.ok(toggle !== null);
		await page.user.click(toggle!);
		assert.equal(toggled, 1);
		assert.ok(document.querySelector("[data-todos-card] svg") !== null);
	});

	it("renders a long list whole in order so the body can scroll to every step", async () => {
		const steps = Array.from({ length: 10 }, (_, index) => ({
			text: `Step ${index + 1}`,
			status: (index < 4 ? "completed" : index === 4 ? "in_progress" : "pending") as TodoStep["status"],
		}));
		page.render(<TodosPanel busy onToggle={() => {}} open stale={false} steps={steps} />);
		await waitFor(() =>
			assert.match(document.querySelector("[data-todos-card]")?.textContent ?? "", /Todos · 4\/10 completed/),
		);
		const rows = Array.from(document.querySelectorAll("[data-todos-step]"));
		assert.equal(rows.length, 10);
		assert.match(rows[0]?.textContent ?? "", /Step 1/);
		assert.match(rows[9]?.textContent ?? "", /Step 10/);
		assert.equal(rows[4]?.getAttribute("data-todos-step"), "in_progress");
	});
});
