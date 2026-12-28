// The artifacts plugin in a real Chromium on a real Pi: what the page stand-ins can't show. An HTML page's own styles
// and scripts run in its frame; a page an agent makes in its session is in the library; a page opens in the pane beside
// the chat by itself; a Markdown page is typed in, live with the agent. Needs a Chromium (`npm run test:browser`).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/pi-roam/v1";
import {
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	testHarness,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const skip = process.env.PI_ROAM_BROWSER_TESTS === "1" ? false : "needs a Chromium: npm run test:browser";

/** A page whose own style and script both show: the script posts what the reader would see to the Pi's page. */
const HTML =
	"<!doctype html><html><head><style>body{background:rgb(1, 2, 3)}</style></head><body><h1>still</h1><script>" +
	'document.querySelector("h1").textContent="drawn";' +
	'parent.postMessage({ seen: getComputedStyle(document.body).backgroundColor + " " + document.querySelector("h1").textContent }, "*");' +
	"</script></body></html>";

describe("artifacts in a browser", { skip, timeout: 60_000 }, () => {
	let p: OpenedPage;
	let h: TestHarness;
	let session: string;
	let pi: string;
	before(async () => {
		p = await openPage(
			{ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: { width: 1500, height: 900, phone: false } },
			context,
		);
		h = await testHarness(p.server, { plugins: [ROOT] }, context);
		await p.open(`/at/w/${h.session}`);
		await p.browser.wait("/^\\/w\\/[^/]+\\/[^/]+/.test(location.pathname)");
		pi = (await p.browser.evaluate<string>("location.pathname")).split("/")[2]!;
		session = `/w/${pi}/${h.session}`;
		// What a frame says of itself, from the next document on: the frame's origin is its own, so nothing else reads it.
		await p.browser.call("Page.addScriptToEvaluateOnNewDocument", {
			source:
				'if (top === window) addEventListener("message", (event) => { if (event.data?.seen) document.documentElement.dataset.seen = event.data.seen; });',
		});
	});
	after(async () => {
		await h?.close(context);
		await p?.close(context);
	});

	/** Runs `code` as the session's agent and answers what it returned, its own result alone. */
	async function agent(code: string): Promise<string> {
		h.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Done.")]),
		]);
		await h.ask("Go on", context);
		return h.results().at(-1)?.text ?? "";
	}

	/** Makes a page in the agent's session; its id. */
	async function made(name: string, source: string): Promise<ThingId> {
		const text = await agent(
			`return await tools.artifacts__page__make({ name: ${JSON.stringify(name)}, source: ${JSON.stringify(source)} });`,
		);
		return /"page": ?"([^"]+)"/.exec(text)![1] as ThingId;
	}

	const pane = (page: ThingId) => `${session}/-/~side/artifacts.pane/${page}?app=pi.coding.app`;
	const text = (selector: string) => `document.querySelector('${selector}')?.innerText ?? ""`;

	it("runs an HTML page's own style and script, in the pane and on its own page", async () => {
		const page = await made("Chart", HTML);
		for (const address of [pane(page), `${session}/t/${page}`]) {
			await p.open(address);
			await p.browser.wait('document.documentElement.dataset.seen === "rgb(1, 2, 3) drawn"');
			const { y, height } = await p.browser.box("[data-artifacts-frame]");
			assert.ok(y + height > 850, `the frame fills the view's height, not its default 150px: ${y} + ${height}`);
		}
		assert.deepEqual(p.browser.errors, []);
	});

	it("shows an older version without changing the page, and restores it as a new one", async () => {
		const page = await made("Versions", HTML);
		await agent(
			`return await tools.artifacts__page__edit({ page: "${page}", edits: [{ old: '"drawn"', new: '"second"' }] });`,
		);
		await p.open(pane(page));
		await p.browser.wait('document.documentElement.dataset.seen?.endsWith("second")');
		await p.browser.wait("document.querySelector('[data-artifacts-versions]') !== null");
		await p.browser.evaluate(
			`(() => { const s = document.querySelector('[data-artifacts-versions]');
			Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, "1");
			s.dispatchEvent(new Event("change", { bubbles: true })); })()`,
		);
		await p.browser.wait('document.documentElement.dataset.seen?.endsWith("drawn")');
		assert.match(await agent(`return await tools.artifacts__page__read({ page: "${page}" });`), /"version": ?2/);
		await p.browser.click("[data-artifacts-restore]");
		await p.browser.wait(`document.querySelector('[data-artifacts-versions]')?.value === "3"`);
		assert.deepEqual(p.browser.errors, []);
	});

	it("lists a page an agent made in its session, and opens it", async () => {
		await made("From a session", "# Hello");
		await p.open(`/w/${pi}?app=artifacts.library`);
		const row = `[...document.querySelectorAll('[data-artifacts-library-row]')].find((one) => one.textContent.startsWith("From a session"))`;
		await p.browser.wait(`${row}?.textContent.includes("v1")`);
		await p.browser.evaluate(`${row}.click()`);
		await p.browser.wait(`(${text("[data-artifacts-markdown]")}).includes("Hello")`);
		assert.deepEqual(p.browser.errors, []);
	});

	it("is typed in where it is read, live with the agent, each side's words kept", async () => {
		const page = await made("Plan", "# Plan\n\nFirst step\n");
		await p.open(pane(page));
		await p.browser.wait(`(${text("[data-artifacts-markdown]")}).includes("First step")`);
		// An agent's edit reaches an open page without a reload.
		await agent(
			`return await tools.artifacts__page__edit({ page: "${page}", edits: [{ old: "First step", new: "First step, planned" }] });`,
		);
		await p.browser.wait(`(${text("[data-artifacts-markdown]")}).includes("planned")`);
		await p.browser.click("[data-artifacts-markdown] p");
		await p.browser.wait("document.querySelector('[data-artifacts-editing]') !== null");
		await typed("Mine. ");
		// No press of Done: what is typed is the page's already.
		let read = "";
		for (let tries = 0; tries < 50 && !read.includes("Mine."); tries += 1) {
			await wait(100);
			read = await agent(`return await tools.artifacts__page__read({ page: "${page}" });`);
		}
		assert.match(read, /Mine\. /);
		assert.match(read, /First step, planned/);
		await p.browser.click("[data-artifacts-done]");
		await p.browser.wait("document.querySelector('[data-artifacts-editing]') === null");
		await p.browser.wait(`(${text("[data-artifacts-markdown]")}).includes("Mine.")`);
		assert.deepEqual(p.browser.errors, []);
	});

	it("keeps a ticked task in the page, with a version once the reader leaves", async () => {
		const page = await made("Todo", "# Todo\n\n- [ ] one\n- [ ] two\n");
		const row = `[...document.querySelectorAll('[data-artifacts-library-row]')].find((one) => one.textContent.startsWith("Todo"))`;
		const boxes = "[...document.querySelectorAll('[data-artifacts-markdown] input')]";
		await p.open(`/w/${pi}?app=artifacts.library`);
		await p.browser.wait(`${row}?.textContent.includes("v1")`);
		await p.browser.evaluate(`${row}.click()`);
		await p.browser.wait(`${boxes}.length === 2`);
		await p.browser.evaluate(`${boxes}[1].click()`);
		await p.browser.wait(`${boxes}[1].checked`);
		assert.equal(await p.browser.evaluate("document.querySelector('[data-artifacts-editing]') === null"), true);
		await wait(500);
		await p.browser.back();
		await p.browser.wait(`${row}?.textContent.includes("v2")`);
		await reads(page, /- \[ \] one\\n- \[x\] two/);
		assert.deepEqual(p.browser.errors, []);
	});

	it("has a version of what was typed when the page is loaded again without Done", async () => {
		const page = await made("Reloaded", "# Reloaded\n\nStart\n");
		await p.open(pane(page));
		await p.browser.wait(`(${text("[data-artifacts-markdown]")}).includes("Start")`);
		await p.browser.click("[data-artifacts-markdown] p");
		await typed("Typed. ");
		await wait(500);
		await p.open(`/w/${pi}?app=artifacts.library`);
		const row = `[...document.querySelectorAll('[data-artifacts-library-row]')].find((one) => one.textContent.startsWith("Reloaded"))`;
		await p.browser.wait(`${row}?.textContent.includes("v2")`);
		assert.deepEqual(p.browser.errors, []);
	});

	it("makes a page beside the chat in that session, where the agent finds it", async () => {
		await p.open(`${session}/-/~side/artifacts.pane?app=pi.coding.app`);
		await p.browser.wait("document.querySelector('[data-artifacts-picker-new]') !== null");
		await p.browser.click("[data-artifacts-picker-new]");
		await p.browser.wait("document.querySelector('[data-artifacts-side-page]') !== null");
		assert.match(await agent("return await tools.artifacts__page__list({});"), /Untitled page/);
		assert.deepEqual(p.browser.errors, []);
	});

	it("opens the editor where a long page is pressed, ready to type", async () => {
		const paragraphs = Array.from(
			{ length: 80 },
			(_, i) => `Paragraph ${i + 1} says **much** the same as the others.`,
		);
		const page = await made("Long", paragraphs.join("\n\n"));
		await p.open(pane(page));
		await p.browser.wait(`document.querySelectorAll('[data-artifacts-markdown] p').length === 80`);
		await p.browser.evaluate(`document.querySelectorAll('[data-artifacts-markdown] p')[59].id = "sixty"`);
		await p.browser.click("#sixty");
		await p.browser.wait("document.querySelector('[data-artifacts-editing]') !== null");
		await p.browser.call("Input.insertText", { text: "HERE" });
		// Within the pressed paragraph, and in view.
		await reads(page, /Paragraph 60 [^\\]*HERE/);
		await p.browser.wait(`(() => { const e = document.querySelector("[data-text-editor]"); const c = e.shadowRoot.querySelector(".cm-content");
			const line = [...c.querySelectorAll(".cm-line")].find((l) => l.textContent.includes("HERE")); if (!line) return false;
			const l = line.getBoundingClientRect(), b = e.getBoundingClientRect(); return l.top >= b.top && l.bottom <= b.bottom; })()`);
		assert.deepEqual(p.browser.errors, []);
	});

	it("runs an HTML page's form, and asks before a link of it opens, the page left as it was", async () => {
		const page = await made(
			"Form",
			"<!doctype html><style>*{margin:0}button,a{display:block;width:100%;height:100px}</style>" +
				'<form><button>Send</button></form><a href="https://a.example/docs?q=1">Docs</a><h1>0</h1><script>' +
				'const say = (seen) => parent.postMessage({ seen }, "*"); let n = 0;' +
				'document.querySelector("form").onsubmit = (e) => { e.preventDefault(); say("sent " + ++n); }; say("loaded");</script>',
		);
		await p.open(pane(page));
		await p.browser.wait('document.documentElement.dataset.seen === "loaded"');
		const press = async (down: number) => {
			const { x, y } = await p.browser.box("[data-artifacts-frame]");
			for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
				await p.browser.call("Input.dispatchMouseEvent", {
					type,
					x: x + 60,
					y: y + down,
					button: "left",
					clickCount: 1,
				});
		};
		// A frame just drawn or moved takes presses where it was, until the browser knows better.
		await wait(500);
		await press(50);
		await p.browser.wait('document.documentElement.dataset.seen === "sent 1"');
		await press(150);
		await p.browser.wait("document.querySelector('[data-artifacts-link] a')?.href === 'https://a.example/docs?q=1'");
		assert.match(await p.browser.text("[data-artifacts-link]"), /https:\/\/a\.example\/docs\?q=1/);
		await wait(500);
		await p.browser.click("[data-artifacts-link] button");
		await p.browser.wait("document.querySelector('[data-artifacts-link]') === null");
		await wait(500);
		await press(50);
		await p.browser.wait('document.documentElement.dataset.seen === "sent 2"');
		assert.deepEqual(p.browser.errors, []);
	});

	/** Waits until the agent reads `page` as `expected`. */
	async function reads(page: ThingId, expected: RegExp): Promise<void> {
		let read = "";
		for (let tries = 0; tries < 30 && !expected.test(read); tries += 1) {
			await wait(100);
			read = await agent(`return await tools.artifacts__page__read({ page: "${page}" });`);
		}
		assert.match(read, expected);
	}

	/** Types `words` into the live editor, which draws in a shadow root of its own. */
	async function typed(words: string): Promise<void> {
		const editor = `(() => { const all = (root) => [...root.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]);
			return all(document.querySelector("[data-artifacts-editing]") ?? document.createElement("i")).find((e) => e.classList?.contains("cm-content")); })()`;
		await p.browser.wait(`${editor} !== undefined`);
		await p.browser.evaluate(`${editor}.focus()`);
		await p.browser.call("Input.insertText", { text: words });
	}
});
