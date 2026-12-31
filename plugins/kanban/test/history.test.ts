// A card's saved shapes, pinned. Pi Roam refuses a store whose recorded version changed, so an edit to any of these
// (also through a shape they share, such as a comment's) leaves every existing board unable to open.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { it } from "node:test";
import { Card, CardV1, CardV2, CardV3, CardV4, CardV5 } from "../contract.ts";

const pinned = (shape: unknown): string =>
	createHash("sha256").update(JSON.stringify(shape)).digest("hex").slice(0, 16);

it("keeps every saved shape of a card as it was: change one by adding a version, then pin that", () => {
	assert.deepEqual([CardV1, CardV2, CardV3, CardV4, CardV5, Card].map(pinned), [
		"791f363409d62da0",
		"a8e04c52f6cd3347",
		"c4b417bf7762a0be",
		"bf0239f718f137c6",
		"593b60c8b2c7dbff",
		"6ddbaa2b4619cc02",
	]);
});
