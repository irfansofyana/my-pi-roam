// The artifacts plugin's skeleton: its name, the page kind it declares, and the limits the rest of the plugin reads.

import assert from "node:assert/strict";
import { it } from "node:test";
import { PageKind, REVISIONS_MAX, SOURCE_BYTES_MAX } from "../contract.ts";
import { artifactsPlugin } from "../plugin.ts";

it("declares the plugin's name, its page kind and its limits", () => {
	assert.equal(artifactsPlugin.name, "artifacts");
	assert.ok(PageKind, "the page kind is declared");
	assert.equal(SOURCE_BYTES_MAX, 4 * 1024 * 1024);
	assert.equal(REVISIONS_MAX, 20);
});
