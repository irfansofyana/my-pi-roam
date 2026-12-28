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

/** What a page may do: inline styles and scripts, nothing fetched, no frames, no forms. */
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
	const policy = `${PAGE_POLICY}; sandbox allow-scripts allow-modals; frame-ancestors 'self'`;
	return framer === undefined
		? { "Content-Security-Policy": policy, "X-Frame-Options": "SAMEORIGIN" }
		: { "Content-Security-Policy": `${policy} ${framer}` };
}

/** `source` as a whole document with a viewport, so a page behaves on a phone. */
export function framed(source: string): string {
	return withHead(source, '<meta name="viewport" content="width=device-width, initial-scale=1">');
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

/** Whether `source`, given with no format, is HTML: it starts as a whole document does. Anything else is Markdown. */
export function looksLikeHtml(source: string): boolean {
	return /^\s*(<!--[\s\S]*?-->\s*)*<(!doctype\s+html|html|head|body|style|script|main|div|section)\b/i.test(source);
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
