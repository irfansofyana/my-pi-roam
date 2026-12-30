// The LiteLLM sheet in a page of a real browser on a real Pi: adding a gateway, its page, turning a model's thinking on, and hiding one.

import assert from "node:assert/strict";
import { it } from "node:test";
import { targetPath } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { standInGateway } from "./gateway.node.ts";

function Page() {
	return <PageView current page={usePageView()} />;
}

it("adds a gateway, opens its page without list bullets, turns thinking on, hides a model and goes back to the list", async () => {
	const page = await componentPage({
		as: "owner",
		address: async ({ pi }) => targetPath([pi], { kind: "workspace", workspace: pi }, { kind: "settings" }),
	});
	page.render(<Page />);
	const one = (selector: string) => document.querySelector<HTMLElement>(selector);
	const button = (words: string) =>
		[...document.querySelectorAll("button")].find((each) => each.textContent!.trim() === words)!;
	await waitFor(() => assert.ok(one("button[data-litellm-gateways]")));
	// Settings lists the place's things a moment later, above this row: a press before that lands on one of them.
	await waitFor(() => assert.ok(one("button[data-things-row]")));
	await page.user.click(one("button[data-litellm-gateways]")!);
	await waitFor(() => assert.ok(one("[data-litellm-add-fields]")));

	const [name, address, key] = document.querySelectorAll("[data-litellm-add-fields] input");
	await page.user.type(name!, "LiteLLM test");
	await page.user.type(address!, await standInGateway());
	await page.user.type(key!, "test-key");
	await page.user.click(button("Add gateway"));

	await waitFor(() => assert.equal(document.querySelectorAll("[data-litellm-model]").length, 2));
	assert.equal(one("[data-litellm-gateway] h2")!.textContent, "LiteLLM test");
	const items = [...document.querySelectorAll("[data-litellm-gateway] li")];
	assert.ok(items.length > 4);
	for (const item of items) {
		assert.equal(item.parentElement!.tagName, "UL");
		assert.equal(getComputedStyle(item).listStyleType, "none");
	}

	const second = document.querySelectorAll("[data-litellm-model]")[1]!;
	assert.doesNotMatch(second.textContent!, / · thinking/);
	await page.user.click(
		[...second.querySelectorAll("button")].find((each) => each.textContent === "Turn thinking on")!,
	);
	await waitFor(() => assert.match(second.textContent!, / · thinking.*Turn thinking off/));

	await page.user.click(button("Hide"));
	await waitFor(() => assert.match(one("[data-litellm-model]")!.textContent!, /Hidden/));
	await page.user.click(button("Back"));
	await waitFor(() => assert.match(one("[data-litellm-gateway-open]")!.textContent!, /LiteLLM test/));
});
