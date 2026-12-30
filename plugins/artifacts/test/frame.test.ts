// What a frame's module reads off a source: the outside addresses its policy blocks, and whether it is HTML at all.

import assert from "node:assert/strict";
import { it } from "node:test";
import { framed, frameHeaders, linkAsked, looksLikeHtml, outsideAddresses, plainLook, standalone } from "../frame.ts";

it("names the outside addresses a page loads or opens, in its tags, styles and scripts", () => {
	const loads: Record<string, string> = {
		'<script src="https://a.example/x.js"></script>': "https://a.example/x.js",
		"<img alt=x src=//a.example/x.png>": "//a.example/x.png",
		"<style>@import 'https://a.example/x.css';</style>": "https://a.example/x.css",
		"<style>p{background:url(https://a.example/x.png)}</style>": "https://a.example/x.png",
		'<script>await fetch("https://a.example/data")</script>': "https://a.example/data",
		"<script>fetch(`https://a.example/data`)</script>": "https://a.example/data",
		'<script>new WebSocket("wss://a.example/live")</script>': "wss://a.example/live",
		"<script>new EventSource('https://a.example/live')</script>": "https://a.example/live",
		'<script>r.open("GET", "https://a.example/data")</script>': "https://a.example/data",
		'<script type="module">import x from "https://a.example/x.js"</script>': "https://a.example/x.js",
		'<script type="module">import "https://a.example/x.js"</script>': "https://a.example/x.js",
	};
	for (const [source, address] of Object.entries(loads)) assert.deepEqual(outsideAddresses(source), [address], source);
});

it("names no address a page only links to, says or holds itself", () => {
	const quiet = [
		'<a href="https://a.example">read</a>',
		"<p>See https://a.example</p>",
		'<script>const home = "https://a.example"; fetch("data:,x")</script>',
		'<svg xmlns="http://www.w3.org/2000/svg"></svg>',
		'<img src="data:image/png;base64,AA//BB">',
	];
	for (const source of quiet) assert.deepEqual(outsideAddresses(source), [], source);
});

it("takes a document or a piece of a page as HTML, and text as Markdown, though it holds some HTML", () => {
	const html = [
		"<!doctype html><p>x",
		" \n<html>",
		"<!-- x --><head>",
		'<svg viewBox="0 0 1 1"></svg>',
		"<h1>Counter</h1>\n<button onclick=go()>+</button>\n<script>\n// # not a heading\nconst a = [1](2);\n</script>",
		"<div>\n  <p>One</p>\n\n  <p>Two</p>\n</div>",
	];
	const markdown = [
		"# Title",
		"a < b",
		"<b>x</b>",
		"",
		"<https://a.example>",
		'<div align="center">\n\n# Tool\n\n</div>\n\nWhat it does.',
		'<p align="center"><img src="x.png"></p>\n\n- one\n- two',
		"<details>\n<summary>More</summary>\n\nSome words.\n\n</details>",
	];
	for (const source of html) assert.ok(looksLikeHtml(source), source);
	for (const source of markdown) assert.ok(!looksLikeHtml(source), source);
});

it("lets a frame run its forms, and neither open, leave nor send by itself", () => {
	const policy = frameHeaders(undefined)["Content-Security-Policy"]!;
	assert.match(policy, /sandbox allow-scripts allow-modals allow-forms;/);
	assert.match(policy, /form-action 'none'/);
	assert.match(policy, /default-src 'none'/);
	assert.match(framed("<p>x"), /artifactsOpen/);
	assert.doesNotMatch(standalone("<p>x"), /artifactsOpen/, "a downloaded page has its links as they are");
});

it("gives a page with no look of its own the reader's, and leaves every other as it is", () => {
	assert.match(framed("<h1>Sales</h1><table border=1><tr><td>1</td></tr></table>"), /color-scheme: light dark/);
	assert.doesNotMatch(standalone("<h1>Sales</h1>"), /color-scheme/);
	const own = [
		"<style>p{color:red}</style><p>x",
		'<p style="color:red">x',
		'<body bgcolor="white">x',
		'<svg viewBox="0 0 1 1"></svg>',
		"<canvas></canvas>",
		'<p id=a>x</p><script>a.style.color = "red"</script>',
	];
	for (const source of own) {
		assert.ok(!plainLook(source), source);
		assert.doesNotMatch(framed(source), /color-scheme/, source);
	}
});

it("hears from a frame only web and mail addresses outside the Pi", () => {
	const pi = "https://pi.example";
	const asked = (artifactsOpen: unknown) => linkAsked({ artifactsOpen }, pi);
	assert.equal(asked("https://a.example/x?y=1"), "https://a.example/x?y=1");
	assert.equal(asked("mailto:a@a.example"), "mailto:a@a.example");
	for (const no of ["https://pi.example/w/1", "javascript:alert(1)", "data:text/html,x", "file:///etc", "/x", 3, null])
		assert.equal(asked(no), undefined, String(no));
	assert.equal(linkAsked(null, pi), undefined);
	assert.equal(linkAsked("https://a.example", pi), undefined);
});
