// The zoom that shows a drawing whole.

import assert from "node:assert/strict";
import { it } from "node:test";
import { fitZoom } from "../zoom.ts";

it("fits a drawing by its tighter side, and never draws it larger than it is", () => {
	const room = { width: 400, height: 200 };
	assert.equal(fitZoom({ width: 800, height: 100 }, room), 0.5);
	assert.equal(fitZoom({ width: 100, height: 800 }, room), 0.25);
	assert.equal(fitZoom({ width: 100, height: 100 }, room), 1);
	assert.equal(fitZoom({ width: 100, height: 100_000 }, room), 0.1, "not smaller than can be seen");
	assert.equal(fitZoom({ width: 0, height: 0 }, room), 1);
});
