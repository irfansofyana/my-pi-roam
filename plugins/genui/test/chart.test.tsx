// A chart drawn in a page of a real browser: bars start at zero and end at their value, a missing value breaks a line,
// pointing and the arrow keys read values, and a narrow card cuts names rather than running over.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { ChartFigure } from "../chart-figure.tsx";
import { chartWidget } from "../chart-widget.ts";
import type { Chart } from "../contract.ts";

const BARS: Chart = {
	type: "bar",
	title: "Change",
	unit: "%",
	labels: ["A name far too long for the room a phone leaves it", "B"],
	series: [{ name: "Now", values: [10, -5] }],
};

const LINES: Chart = {
	type: "line",
	title: "Visits",
	labels: ["Mon", "Tue", "Wed", "Thu"],
	series: [
		{ name: "Web", values: [1, 2, null, 4] },
		{ name: "App", values: [3, 3, 3, 3] },
	],
};

it("draws bars from zero, both ways, inside a phone's width", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<ChartFigure chart={BARS} width={300} />);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-genui-bar]").length, 2));
	const [up, down] = [...document.querySelectorAll<SVGPathElement>("[data-genui-bar] path")].map((bar) =>
		bar.getBBox(),
	);
	assert.ok(Math.abs(up!.x - (down!.x + down!.width)) < 1, "they meet at zero");
	assert.ok(Math.abs(up!.width - down!.width * 2) < 1, "twice the value is twice the length");
	for (const text of document.querySelectorAll<SVGTextElement>("svg text")) {
		const box = text.getBBox();
		assert.ok(box.x >= -1 && box.x + box.width <= 301, `${text.textContent} stays inside`);
	}
});

it("breaks a line at a missing value and reads values by keyboard", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<ChartFigure chart={LINES} width={400} />);
	await waitFor(() => assert.equal(document.querySelectorAll("polyline").length, 3));
	document.querySelector<SVGSVGElement>("svg")!.focus();
	await page.user.keyboard("{ArrowRight}{ArrowRight}");
	await waitFor(() => assert.equal(document.querySelector("[data-genui-tooltip]")?.textContent, "Tue2Web3App"));
});

it("saves as a page of its own, with the agent's words as text", () => {
	const html = chartWidget({ ...LINES, title: "<script>alert(1)</script>" }, "<svg></svg>", 600);
	assert.doesNotMatch(html, /<script/);
	assert.match(html, /<svg><\/svg>/);
	assert.match(html, /<th scope="row">Wed<\/th><td>–<\/td><td>3<\/td>/);
});
