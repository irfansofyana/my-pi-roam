// An HTML page as the page route serves it into its frame, and as a downloaded file. It needs an address of its own: a
// frame given its document inline (`srcdoc`) inherits the Pi's page's CSP, which blocks a page's own styles and scripts.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { PageId } from "./contract.ts";
import { artifactsPlugin } from "./plugin.ts";

/** The page route's path: below it, the page's workspace, its id and the revision's number. */
export const FRAME_PATH = artifactsPlugin.route("frame");

/** The route's address of revision `version` of `page` as seen from `workspace`. */
export function framePath(workspace: WorkspaceId, page: PageId, version: number): string {
	return `${FRAME_PATH}/${encodeURIComponent(workspace)}/${encodeURIComponent(page)}/${version}`;
}

/**
 * The frame's sandbox. A form runs the page's own submit handler (`form-action` keeps it from sending anything). No
 * popups and no navigation out: a page's link is asked for by `LINKS` and opened by the reader.
 */
export const FRAME_SANDBOX = "allow-scripts allow-modals allow-forms";

/** What a page may do: inline styles and scripts; nothing fetched, no frames, no form sent. */
const PAGE_POLICY = [
	"default-src 'none'",
	"style-src 'unsafe-inline'",
	"script-src 'unsafe-inline' 'unsafe-eval'",
	"img-src data: blob:",
	"font-src data:",
	"media-src data: blob:",
	"frame-src 'none'",
	"object-src 'none'",
	"base-uri 'none'",
	"form-action 'none'",
].join("; ");

/**
 * What a framed page's answer adds: its policy, sandboxed without `allow-same-origin` (an opaque origin, so it reaches
 * none of the Pi's sign-in, storage or data), framed by the Pi's own page and the request's framer alone.
 */
export function frameHeaders(framer: string | undefined): Readonly<Record<string, string>> {
	const policy = `${PAGE_POLICY}; sandbox ${FRAME_SANDBOX}; frame-ancestors 'self'`;
	return framer === undefined
		? { "Content-Security-Policy": policy, "X-Frame-Options": "SAMEORIGIN" }
		: { "Content-Security-Policy": `${policy} ${framer}` };
}

/** What a framed page posts to the Pi's page when a link of it is pressed: the address, for the reader to open. */
export type LinkAsked = { readonly artifactsOpen: string };

/**
 * The script before a framed page's own. The sandbox opens nothing, and a link followed in the frame would only load
 * the page again, so a link's address is posted out instead. The page's own handlers go first.
 */
const LINKS = `<script>(() => {
	const ask = (to) => {
		try { parent.postMessage({ artifactsOpen: new URL(to, document.baseURI).href }, "*"); } catch {}
	};
	addEventListener("click", (event) => {
		if (event.defaultPrevented) return;
		const link = event.composedPath().find((at) => at.localName === "a" && at.hasAttribute("href"));
		const to = link?.getAttribute("href") ?? "#";
		if (to.startsWith("#") || /^(javascript|blob|data):/i.test(to)) return;
		event.preventDefault();
		ask(to);
	});
	window.open = (to) => { if (to) ask(String(to)); return null; };
})()</script>`;

/** The address `data`, posted by a frame, asks to open: a web or mail one outside the Pi at `origin`, else nothing. */
export function linkAsked(data: unknown, origin: string): string | undefined {
	const asked = (data as Partial<LinkAsked> | null)?.artifactsOpen;
	if (typeof asked !== "string" || !URL.canParse(asked)) return undefined;
	const url = new URL(asked);
	return /^(https?|mailto):$/.test(url.protocol) && url.origin !== origin ? url.href : undefined;
}

/**
 * What a page with no look of its own is drawn with: the reader's light or dark, a plain font and a reading measure,
 * instead of the browser's black serif on white.
 */
const PLAIN = `<style>
:root { color-scheme: light dark; font: 16px/1.6 system-ui, sans-serif; }
body { max-width: 760px; margin: 0 auto; padding: 20px 16px 48px; }
h1, h2, h3 { line-height: 1.25; }
table { border-collapse: collapse; }
th, td { padding: 6px 12px; border: 1px solid color-mix(in srgb, currentColor 25%, transparent); text-align: start; }
img, video { max-width: 100%; height: auto; }
</style>`;

/**
 * Anything a page sets its own look with, or draws in colors it chose for a white page: styles, old color attributes,
 * a drawing, a script that styles.
 */
const OWN_LOOK =
	/<(style|font|svg|canvas)\b|\s(style|bgcolor|color|background)\s*=|stylesheet|color-scheme|\.style\b|\.cssText\b/i;

/** Whether `source` says nothing of how it looks. */
export function plainLook(source: string): boolean {
	return !OWN_LOOK.test(source);
}

/** `source` as a whole document with a viewport, so a page behaves on a phone, and its links asked for. */
export function framed(source: string): string {
	const look = plainLook(source) ? PLAIN : "";
	return withHead(source, `<meta name="viewport" content="width=device-width, initial-scale=1">${look}${LINKS}`);
}

/** `source` as a file of its own: its policy goes with it, as no route adds it there. */
export function standalone(source: string): string {
	return withHead(
		source,
		`<meta http-equiv="Content-Security-Policy" content="${PAGE_POLICY}">` +
			'<meta name="viewport" content="width=device-width, initial-scale=1">',
	);
}

/** `source` with `head` first in its head; a fragment becomes a document. */
function withHead(source: string, head: string): string {
	if (/<head(\s[^>]*)?>/i.test(source)) return source.replace(/<head(\s[^>]*)?>/i, (tag) => `${tag}${head}`);
	if (/<html(\s[^>]*)?>/i.test(source))
		return source.replace(/<html(\s[^>]*)?>/i, (tag) => `${tag}<head>${head}</head>`);
	return `<!doctype html><html><head>${head}</head><body>${source}</body></html>`;
}

/** How a whole document starts, or a piece that is nothing but a page's own. */
const DOCUMENT = /^<(!doctype\s+html|html|head|body|style|script|svg|canvas|main)\b/i;

/** How a piece of a page may start; a Markdown text may too (a centred title). */
const BLOCK =
	/^<(div|section|article|header|footer|nav|aside|h[1-6]|p|ul|ol|dl|table|form|fieldset|button|input|label|select|textarea|details|figure|pre|template)\b/i;

/** What only Markdown writes: a heading, a list, a quote, a fence, a table, a link, bold, a paragraph under a blank line. */
const MARKDOWN =
	/^ {0,3}(#{1,6}\s|[-*+]\s|\d{1,9}[.)]\s|>|```|~~~|\|.*\|\s*$)|!?\[[^\]\n]*\]\([^)\n]*\)|\*\*\S|\n[ \t]*\n[^\s<]/m;

/**
 * Whether `source`, given with no format, is HTML: a whole document, or a piece of one with no Markdown in it (its
 * scripts, styles and preformatted text aside). Anything else is Markdown.
 */
export function looksLikeHtml(source: string): boolean {
	const start = source.replace(/^\s*(<!--[\s\S]*?-->\s*)*/, "");
	if (DOCUMENT.test(start)) return true;
	if (!BLOCK.test(start)) return false;
	return !MARKDOWN.test(start.replace(/<(script|style|pre|textarea)\b[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->/gi, ""));
}

/**
 * The addresses an HTML page would load from outside, which its frame blocks: what a make or a save answers to fix.
 * In a script, those written out where they are opened; one put together as the script runs isn't seen.
 */
export function outsideAddresses(source: string): string[] {
	const found = new Set<string>();
	const tags =
		/<(?:script|link|img|iframe|video|audio|source)\b[^>]*?\b(?:src|href)\s*=\s*["']?((?:https?:)?\/\/[^\s"'>]+)/gi;
	for (const match of source.matchAll(tags)) found.add(match[1]!);
	for (const match of source.matchAll(/(?:@import\s+(?:url\()?|url\()\s*["']?((?:https?:)?\/\/[^\s"')]+)/gi))
		found.add(match[1]!);
	const scripts =
		/\b(?:fetch|import|importScripts|WebSocket|EventSource|sendBeacon|(?:Shared)?Worker|open\s*\(\s*["'`]\w+["'`]\s*,|from(?=\s*["']))\s*\(?\s*["'`]((?:(?:https?|wss?):)?\/\/[^\s"'`<>]+)/g;
	for (const match of source.matchAll(scripts)) found.add(match[1]!);
	return [...found].slice(0, 20);
}
