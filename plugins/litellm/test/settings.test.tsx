// The LiteLLM sheet in a page of a real browser on a real Pi: adding a gateway, finding a model and changing it, and
// removing the gateway.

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

it("adds a gateway, finds a model, changes only what was typed, hides it, and asks before removing the gateway", async () => {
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
	assert.ok(items.length > 2);
	for (const item of items) {
		assert.equal(item.parentElement!.tagName, "UL");
		assert.equal(getComputedStyle(item).listStyleType, "none");
	}

	// Once it answers, its address and keys fold away: the models are what the page is opened for.
	assert.equal(one("[data-litellm-connection]")!.getAttribute("aria-expanded"), "false");

	const rows = () => [...document.querySelectorAll<HTMLElement>("[data-litellm-model]")];
	const search = one("[data-litellm-models] input")! as HTMLInputElement;
	await page.user.type(search, "gpt4");
	await waitFor(() =>
		assert.deepEqual(
			rows().map((row) => row.dataset.litellmModel),
			["gpt-4o"],
		),
	);
	assert.equal(one("[data-litellm-found]")!.textContent, "1 of 2");
	await page.user.type(search, "zzz");
	await waitFor(() => assert.match(one("[data-litellm-none]")!.textContent!, /No model matches “gpt4zzz”/));
	await page.user.click(button("Show all models"));
	await waitFor(() => assert.equal(rows().length, 2));

	const gpt = () => rows().find((row) => row.dataset.litellmModel === "gpt-4o")!;
	const open = () => page.user.click(gpt().querySelector("[data-litellm-model-open]")!);
	const badges = () => gpt().querySelector("[data-litellm-model-open]")!.textContent!;
	await open();
	const toggle = (which: string) =>
		page.user.click(
			gpt().querySelector(`[data-litellm-${which}] [role=switch], [data-litellm-${which}][role=switch]`)!,
		);
	assert.doesNotMatch(badges(), /Thinking/);
	await toggle("thinking");
	await waitFor(() => assert.match(badges(), /Thinking/));

	// The levels it is offered at, one of them always left.
	const level = (name: string) => gpt().querySelector<HTMLButtonElement>(`[data-litellm-level=${name}]`)!;
	assert.equal(level("max").getAttribute("aria-pressed"), "false");
	await page.user.click(level("max"));
	await waitFor(() => assert.equal(level("max").getAttribute("aria-pressed"), "true"));
	assert.equal(level("low").getAttribute("aria-pressed"), "true");

	// JSON that isn't any, or that Pi doesn't know, is not saved.
	await page.user.click(gpt().querySelector("[data-litellm-advanced]")!);
	const compat = () => gpt().querySelector<HTMLTextAreaElement>("textarea[data-litellm-field=compat]")!;
	const saving = () => gpt().querySelector<HTMLButtonElement>("[data-litellm-save]")!;
	await page.user.click(compat());
	await page.user.type(compat(), '{ "supportsNothing": true }');
	await waitFor(() => assert.equal(compat().getAttribute("aria-invalid"), "true"));
	assert.equal(saving().disabled, true);
	await page.user.clear(compat());
	await page.user.click(compat());
	await page.user.type(compat(), '{ "supportsStore": false }');
	await waitFor(() => assert.equal(saving().disabled, false));
	await page.user.click(saving());
	await waitFor(() => assert.doesNotMatch(badges(), /Unsaved/));
	assert.match(compat().value, /"supportsStore": false/);

	// What is typed waits for Save, also while another model is looked up.
	const output = () =>
		gpt().querySelector<HTMLInputElement>(
			"[data-litellm-field=maxTokens] input, input[data-litellm-field=maxTokens]",
		)!;
	const save = () => gpt().querySelector<HTMLButtonElement>("[data-litellm-save]")!;
	await page.user.clear(output());
	assert.equal(save().disabled, true, "an empty field is not saved");
	await page.user.type(output(), "5000");
	await page.user.type(search, "claude");
	await waitFor(() =>
		assert.deepEqual(
			rows().map((row) => row.dataset.litellmModel),
			["claude-sonnet-4-5"],
		),
	);
	await page.user.clear(search);
	await waitFor(() => assert.match(badges(), /Unsaved/));
	assert.equal(output().value, "5000");
	await page.user.click(save());
	await waitFor(() => assert.match(badges(), /5k out/));
	assert.doesNotMatch(badges(), /Unsaved/);

	// The open model stays while its group no longer has it, and leaves once it is closed.
	await page.user.click(one("[data-litellm-group=thinking]")!);
	await waitFor(() =>
		assert.deepEqual(
			rows().map((row) => row.dataset.litellmModel),
			["gpt-4o"],
		),
	);
	await toggle("visible");
	await waitFor(() => assert.match(badges(), /Hidden/));
	await toggle("thinking");
	await waitFor(() => assert.doesNotMatch(badges(), /Thinking/));
	await open();
	await waitFor(() => assert.equal(rows().length, 0));
	await page.user.click(button("Show all models"));
	await waitFor(() => assert.equal(rows().length, 2));

	await open();
	await page.user.click(gpt().querySelector("[data-litellm-reset]")!);
	await waitFor(() => assert.doesNotMatch(badges(), /Hidden|Customized|5k out/));

	await page.user.click(button("Back"));
	await waitFor(() => assert.match(one("[data-litellm-gateway-open]")!.textContent!, /LiteLLM test/));
	await page.user.click(one("[data-litellm-gateway-open]")!);
	await waitFor(() => assert.ok(button("Remove gateway")));
	await page.user.click(button("Remove gateway"));
	await waitFor(() => assert.ok(button("Remove")));
	assert.ok(one("[data-litellm-gateway]"), "nothing is removed before the answer");
	await page.user.click(button("Remove"));
	await waitFor(() => assert.ok(one("[data-litellm-gateway]") === null));
	await waitFor(() => assert.ok(one("[data-litellm-gateway-open]") === null));
});
