// The route that serves Excalidraw's app into its frame, and the frame's policy. The page is the hosted server's and the
// same for everyone: nothing of a drawing or a person is in it (a drawing is posted into the frame by `stage.ts`).

import type { AppPage } from "./hosted.ts";
import { excalidrawPlugin } from "./plugin.ts";

/** The app's address on the Pi. */
export const FRAME_PATH = excalidrawPlugin.route("frame");

/** The frame's sandbox: scripts and the editor's own forms. No origin of its own, popups, navigation or downloads. */
export const FRAME_SANDBOX = "allow-scripts allow-forms";

/**
 * What the app's answer adds: it may load from the hosts it declared and nowhere else, sandboxed without
 * `allow-same-origin` (so it reaches none of the Pi's sign-in, storage or data), framed by the Pi's own page and the
 * request's framer alone.
 */
export function frameHeaders(page: AppPage, framer: string | undefined): Readonly<Record<string, string>> {
	const from = page.resources.join(" ");
	const policy = [
		"default-src 'none'",
		`script-src 'unsafe-inline' ${from}`,
		`style-src 'unsafe-inline' ${from}`,
		`font-src data: ${from}`,
		`img-src data: blob: ${from}`,
		`media-src data: blob: ${from}`,
		`connect-src ${page.connect.length === 0 ? "'none'" : page.connect.join(" ")}`,
		"worker-src blob:",
		"frame-src 'none'",
		"object-src 'none'",
		"base-uri 'none'",
		"form-action 'none'",
		`sandbox ${FRAME_SANDBOX}`,
		`frame-ancestors 'self'${framer === undefined ? "" : ` ${framer}`}`,
	].join("; ");
	return framer === undefined
		? { "Content-Security-Policy": policy, "X-Frame-Options": "SAMEORIGIN" }
		: { "Content-Security-Policy": policy };
}
