// The Todos panel in a page of a real browser: the heading counts and labels, every step in the list's own order (completed
// too, so the scrollable body can reach the first and last), its status icons, an in-progress step's Progress note,
// collapse and clear controls, "from earlier" and "agent idle", the folded all-completed heading, and a long list
// rendered whole in order.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import type { TodoStep } from "../contract.ts";
import { TodosPanel } from "../todos-card.tsx";

const STEPS: readonly TodoStep[] = [
	{ text: "Read the code", status: "completed" },
	{ text: "Update the card", status: "in_progress", note: "Tightening the layout" },
	{ text: "Fix the tests", status: "blocked", note: "waiting on the API" },
	{ text: "Write docs", status: "pending" },
	{ text: "Ship it", status: "pending" },
];

describe("the Todos panel", () => {
	it("shows the heading and every step in order (completed too), with its status icons", async () => {
		const page = await componentPage();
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
		assert.match(document.querySelector("[data-todos-toggle]")?.textContent ?? "", /Todos · 1\/5 done · 1 blocked/);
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
		const page = await componentPage();
		const steps: readonly TodoStep[] = [
			{ text: "Read the code", status: "completed" },
			{ text: "Read the tests", status: "completed" },
			{ text: "Update the card", status: "in_progress", note: "Tightening the layout" },
			{ text: "Write docs", status: "pending" },
		];
		page.render(<TodosPanel busy onToggle={() => {}} open stale={false} steps={steps} />);
		await waitFor(() =>
			assert.match(document.querySelector("[data-todos-card]")?.textContent ?? "", /Todos · 2\/4 done/),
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
		const page = await componentPage();
		page.render(
			<TodosPanel
				busy={false}
				onToggle={() => {}}
				open
				stale={false}
				steps={[{ text: "A", status: "in_progress" }]}
			/>,
		);
		await page.screen.findByText(/Todos · 0\/1 done · agent idle/);
	});

	it("marks a list from an earlier run as from earlier", async () => {
		const page = await componentPage();
		page.render(<TodosPanel busy onToggle={() => {}} open stale steps={[{ text: "A", status: "pending" }]} />);
		await page.screen.findByText(/Todos · 0\/1 done · from earlier/);
	});

	it("folds an all-completed list to its heading with a check, opening to the completed steps", async () => {
		const page = await componentPage();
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
		assert.match(document.querySelector("[data-todos-toggle]")?.textContent ?? "", /Todos · 1\/1 done/);
		assert.equal(document.querySelector("[data-todos-list]"), null);
		const toggle = document.querySelector("[data-todos-toggle]");
		assert.ok(toggle !== null);
		await page.user.click(toggle!);
		assert.equal(toggled, 1);
		assert.ok(document.querySelector("[data-todos-card] svg") !== null);
	});

	it("opens at the step that matters now, follows it, and leaves a person's own scrolling alone", async () => {
		const page = await componentPage();
		let draw: (now: number, blocked?: number) => void = () => {};
		function Changing() {
			const [{ now, blocked }, set] = useState<{ now: number; blocked?: number | undefined }>({ now: 6 });
			draw = (now, blocked) => set({ now, blocked });
			const steps = Array.from({ length: 12 }, (_, at): TodoStep => {
				const text = `Step ${at + 1}`;
				if (at === blocked) return { text, status: "blocked", note: "waiting" };
				return { text, status: at < now ? "completed" : at === now ? "in_progress" : "pending" };
			});
			return <TodosPanel busy onToggle={() => {}} open stale={false} steps={steps} />;
		}
		page.render(<Changing />);
		const list = () => document.querySelector<HTMLElement>("[data-todos-list]")!;
		const inSight = (status: TodoStep["status"]) => {
			const row = document.querySelector(`[data-todos-step="${status}"]`)!.getBoundingClientRect();
			const body = list().getBoundingClientRect();
			return row.top >= body.top && row.bottom <= body.bottom;
		};
		await waitFor(() => assert.ok(document.querySelector("[data-todos-list]")));
		assert.ok(inSight("in_progress"));
		assert.ok(list().scrollTop > 0);
		draw(8);
		await waitFor(() =>
			assert.match(document.querySelector("[data-todos-step=in_progress]")!.textContent!, /Step 9/),
		);
		assert.ok(inSight("in_progress"));
		list().scrollTop = 0;
		draw(8);
		await page.loaded();
		assert.equal(list().scrollTop, 0, "the same step again moves nothing");
		draw(8, 3);
		await waitFor(() => assert.ok(inSight("blocked")));
	});

	it("keeps the step in progress in sight with a blocked one just below it", async () => {
		const page = await componentPage();
		const steps: readonly TodoStep[] = [
			{ text: "Read the code", status: "completed" },
			{ text: "Move the rule", status: "completed" },
			{ text: "Update the total", status: "in_progress", note: "Rounding per line" },
			{ text: "Add tests", status: "pending" },
			{ text: "Ask about shipping", status: "blocked" },
			{ text: "Write the changelog", status: "pending" },
		];
		page.render(<TodosPanel busy onToggle={() => {}} open stale={false} steps={steps} />);
		await waitFor(() => assert.ok(document.querySelector("[data-todos-list]") !== null));
		const body = document.querySelector("[data-todos-list]")!.getBoundingClientRect();
		for (const status of ["in_progress", "blocked"]) {
			const row = document.querySelector(`[data-todos-step="${status}"]`)!.getBoundingClientRect();
			assert.ok(row.top >= body.top - 1 && row.bottom <= body.bottom + 1, status);
		}
	});

	it("shows whole rows at its end: the first one in sight is not cut by the heading", async () => {
		const page = await componentPage();
		const steps = Array.from({ length: 6 }, (_, at): TodoStep => {
			const status = at < 2 ? "completed" : at === 2 ? "in_progress" : at === 4 ? "blocked" : "pending";
			return { text: `Step ${at + 1}`, status };
		});
		page.render(<TodosPanel busy onToggle={() => {}} open stale={false} steps={steps} />);
		const list = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-todos-list]");
			assert.ok(found !== null && found.scrollTop > 0);
			return found;
		});
		assert.ok(list.scrollTop + list.clientHeight >= list.scrollHeight - 1, "the list is at its end");
		const top = list.getBoundingClientRect().top;
		const cut = Array.from(list.children).filter((row) => {
			const box = row.getBoundingClientRect();
			return box.top < top - 1 && box.bottom > top + 1;
		});
		assert.deepEqual(
			cut.map((row) => row.textContent),
			[],
		);
	});

	it("renders a long list whole in order so the body can scroll to every step", async () => {
		const page = await componentPage();
		const steps = Array.from({ length: 10 }, (_, index) => ({
			text: `Step ${index + 1}`,
			status: (index < 4 ? "completed" : index === 4 ? "in_progress" : "pending") as TodoStep["status"],
		}));
		page.render(<TodosPanel busy onToggle={() => {}} open stale={false} steps={steps} />);
		await waitFor(() =>
			assert.match(document.querySelector("[data-todos-card]")?.textContent ?? "", /Todos · 4\/10 done/),
		);
		const rows = Array.from(document.querySelectorAll("[data-todos-step]"));
		assert.equal(rows.length, 10);
		assert.match(rows[0]?.textContent ?? "", /Step 1/);
		assert.match(rows[9]?.textContent ?? "", /Step 10/);
		assert.equal(rows[4]?.getAttribute("data-todos-step"), "in_progress");
	});
});
