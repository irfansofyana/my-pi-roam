// The studio beside a chat in a real Chromium on a real Pi: a drawing is zoomed past the pane, dragged and fitted, and
// Ask the agent names the diagram in the next message to the agent. Needs a Chromium
// (`npm run test:browser`).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/pi-roam/v1";
import {
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	testHarness,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { DiagramKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const skip = process.env.PI_ROAM_BROWSER_TESTS === "1" ? false : "needs a Chromium: npm run test:browser";

const CODE = `flowchart TD\n${Array.from({ length: 12 }, (_, i) => `  N${i}[Step ${i}] --> N${i + 1}[Step ${i + 1}]`).join("\n")}`;

describe("the studio in a browser", { skip, timeout: 40_000 }, () => {
	let p: OpenedPage;
	let h: TestHarness;
	let diagram: ThingId;
	before(async () => {
		p = await openPage(
			{ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: { width: 1500, height: 900, phone: false } },
			context,
		);
		h = await testHarness(p.server, { plugins: [ROOT], settings: "agent thing" }, context);
		const things = await thingsStore(p.server.host, context);
		const by = { kind: "person", person: p.as.person } as const;
		const made = { kind: DiagramKind.name, name: "Checkout flow", workspace: h.workspace, input: { code: CODE }, by };
		diagram = await things.make(made, context);
		await p.open(`/w/${things.pi}/${h.session}/-/~side/mermaid-studio.pane/${diagram}?app=pi.coding.app`);
		await p.browser.wait("document.querySelector('[data-mermaid-stage] [data-state=drawn] svg') !== null");
	});
	after(async () => {
		await h?.close(context);
		await p?.close(context);
	});

	const read = <T>(expression: string) => p.browser.evaluate<T>(expression);
	const drawing = () => p.browser.box("[data-mermaid-stage] [data-state=drawn] svg");
	const canvas = "document.querySelector('[data-mermaid-canvas]')";
	const zoom = () => read<string>("document.querySelector('[data-mermaid-zoom]').textContent");

	it("zooms past the pane's width at the pointer, moves by dragging, and fits the whole drawing", async () => {
		await p.browser.click("[data-mermaid-mode-button=diagram]");
		await p.browser.wait("document.querySelector('[data-mermaid-pane=code]') === null");
		const own = await drawing();
		assert.equal(await zoom(), "100%");
		const room = await p.browser.box("[data-mermaid-canvas]");
		const [x, y] = [room.x + room.width / 2, room.y + 60];
		assert.ok(room.y + room.height > 850, "the canvas takes the pane's whole height");
		// A pinch: what is under the pointer stays there.
		const along = (y - own.y) / own.height;
		for (let turn = 0; turn < 8; turn++) {
			await p.browser.call("Input.dispatchMouseEvent", {
				type: "mouseWheel",
				x,
				y,
				deltaX: 0,
				deltaY: -25,
				modifiers: 2,
			});
		}
		await p.browser.wait("Number.parseInt(document.querySelector('[data-mermaid-zoom]').textContent) > 700");
		const large = await drawing();
		assert.ok(large.width > room.width, `${large.width} is wider than the pane's ${room.width}`);
		assert.ok(Math.abs((y - large.y) / large.height - along) < 0.01, "zoomed at the pointer");
		assert.equal(await read("document.documentElement.clientWidth"), 1500, "the page itself did not zoom");

		const before = await read<number>(`${canvas}.scrollTop`);
		await p.browser.drag("[data-mermaid-canvas]", x, room.y + room.height / 2 - 150);
		const moved = (await read<number>(`${canvas}.scrollTop`)) - before;
		assert.ok(Math.abs(moved - 150) < 3, `moved with the mouse: ${moved}`);

		await p.browser.click("[data-mermaid-zoom-fit]");
		await p.browser.wait(`${canvas}.scrollHeight <= ${canvas}.clientHeight`);
		const whole = await drawing();
		assert.ok(whole.y >= room.y && whole.y + whole.height <= room.y + room.height + 1);
		await p.browser.click("[data-mermaid-zoom]");
		await p.browser.wait("document.querySelector('[data-mermaid-zoom]').textContent === '100%'");
		assert.ok(Math.abs((await drawing()).width - own.width) < 1, "its own size again");
		assert.deepEqual(p.browser.errors, []);
	});

	it("still zooms at the pointer after the code alone was shown", async () => {
		await p.browser.click("[data-mermaid-mode-button=code]");
		await p.browser.wait(`${canvas} === null`);
		await p.browser.click("[data-mermaid-mode-button=diagram]");
		await p.browser.wait("document.querySelector('[data-mermaid-stage] [data-state=drawn] svg') !== null");
		const room = await p.browser.box("[data-mermaid-canvas]");
		await p.browser.call("Input.dispatchMouseEvent", {
			type: "mouseWheel",
			x: room.x + room.width / 2,
			y: room.y + 60,
			deltaX: 0,
			deltaY: -25,
			modifiers: 2,
		});
		await p.browser.wait("document.querySelector('[data-mermaid-zoom]').textContent === '128%'");
		await p.browser.click("[data-mermaid-zoom]");
		await p.browser.wait("document.querySelector('[data-mermaid-zoom]').textContent === '100%'");
	});

	it("names the diagram in the next message to the agent", async () => {
		await p.browser.wait("document.querySelector('[data-mermaid-ask-agent]') !== null");
		await p.browser.click("[data-mermaid-ask-agent]");
		await p.browser.wait("document.querySelector('[data-composer-field]').textContent.includes('Checkout flow')");
		assert.equal(await p.browser.text("[data-mermaid-ask-agent]"), "Added to your message");
		await p.browser.call("Input.insertText", { text: "how many steps?" });
		await p.browser.enter();
		const sent =
			"document.querySelector('[data-mention-type=\"mermaid-studio.diagram\"]:not([data-composer-field] *)')";
		await p.browser.wait(`${sent}?.textContent.includes("Checkout flow")`);
		assert.match(await p.browser.text("body"), /how many steps\?/);
		assert.deepEqual(p.browser.errors, []);
	});
});
