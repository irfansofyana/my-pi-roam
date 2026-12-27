// One page's source in a sandboxed frame: scripts and modals may run, the page has an opaque origin of its own, and
// its own CSP keeps it self-contained — inline styles and scripts, no network, no frames, no forms.

import { useMemo } from "react";
import styles from "./artifacts.module.css";

/** A page is one self-contained document: inline styles and scripts, nothing fetched. */
const PAGE_CSP = [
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

/** `source` with the CSP and a viewport meta, so a page of its own behaves on a phone. */
export function framed(source: string): string {
	const head =
		`<meta http-equiv="Content-Security-Policy" content="${PAGE_CSP}">` +
		'<meta name="viewport" content="width=device-width, initial-scale=1">';
	if (/<head[^>]*>/i.test(source)) return source.replace(/<head[^>]*>/i, (head0) => `${head0}${head}`);
	if (/<html[^>]*>/i.test(source)) return source.replace(/<html[^>]*>/i, (html) => `${html}<head>${head}</head>`);
	return `<!doctype html><html><head>${head}</head><body>${source}</body></html>`;
}

/** The page drawn in its frame. */
export function PageFrame({ source, title }: { readonly source: string; readonly title: string }): React.JSX.Element {
	const document = useMemo(() => framed(source), [source]);
	return (
		<iframe
			className={styles.frame}
			title={title}
			sandbox="allow-scripts allow-modals"
			srcDoc={document}
			data-artifacts-frame=""
		/>
	);
}

/** Downloads a page as one self-contained HTML file, named after it. */
export function downloadSource(name: string, source: string): void {
	const file = `${
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 60) || "page"
	}.html`;
	const url = URL.createObjectURL(new Blob([framed(source)], { type: "text/html;charset=utf-8" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = file;
	link.click();
	URL.revokeObjectURL(url);
}
