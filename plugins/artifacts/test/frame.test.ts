// What a frame's module reads off a source: the outside addresses its policy blocks, and whether it is HTML at all.

import assert from "node:assert/strict";
import { it } from "node:test";
import { looksLikeHtml, outsideAddresses } from "../frame.ts";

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

it("takes a whole document as HTML, and text or a fragment as Markdown", () => {
	for (const source of ["<!doctype html><p>x", " \n<html>", "<!-- x --><head>"])
		assert.ok(looksLikeHtml(source), source);
	for (const source of ["# Title", "a < b", "<b>x</b>", ""]) assert.ok(!looksLikeHtml(source), source);
});
