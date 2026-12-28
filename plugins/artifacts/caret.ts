// From a press on a rendered page to the caret in its editor: the words before the press, and the editor put there.

import { placeOf } from "./markdown-source.ts";

/** What a rendered page draws beside its source's words: a code block's buttons, a diagram, a formula. */
const DRAWN = "button, svg, math, [aria-hidden=true]";

/** Where in `source` the point (`x`, `y`) of its rendered page `root` is; its start when no text is there. */
export function sourceAt(root: Element, source: string, x: number, y: number): number {
	const caret = caretAt(x, y);
	if (caret === undefined || !root.contains(caret.node)) return 0;
	const words: string[] = [];
	const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	for (let node = walk.nextNode(); node !== null; node = walk.nextNode()) {
		const place = caret.node.compareDocumentPosition(node);
		const here = node === caret.node;
		// The caret may be beside elements instead of in a text: then what comes before it counts whole.
		if (!here && (place & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) break;
		if (node.parentElement?.closest(DRAWN)) continue;
		const text = node.textContent ?? "";
		words.push(...(here ? text.slice(0, caret.offset) : text).split(/\s+/).filter((word) => word !== ""));
	}
	return placeOf(source, words);
}

/** Where in `source` its rendered page `root`, scrolled, starts to show. */
export function sourceShown(root: HTMLElement, source: string): number {
	if (root.scrollTop === 0) return 0;
	const box = (root.firstElementChild ?? root).getBoundingClientRect();
	return sourceAt(root, source, box.left + 24, root.getBoundingClientRect().top + 24);
}

/** The caret a press at (`x`, `y`) would set, by whichever way the browser has. */
function caretAt(x: number, y: number): { readonly node: Node; readonly offset: number } | undefined {
	if (typeof document.caretPositionFromPoint === "function") {
		const at = document.caretPositionFromPoint(x, y);
		return at === null ? undefined : { node: at.offsetNode, offset: at.offset };
	}
	const range = document.caretRangeFromPoint?.(x, y);
	return range ? { node: range.startContainer, offset: range.startOffset } : undefined;
}

/** What is used of the editor's view (CodeMirror's `EditorView`). */
type View = {
	readonly state: { readonly doc: { readonly length: number } };
	readonly constructor: { scrollIntoView?(at: number, options: { y: "center" }): unknown };
	dispatch(change: { selection: { anchor: number }; effects?: unknown }): void;
};

/**
 * Focuses the editor in `root` with the caret at `at`, in view. `TextEditor` takes no place to start at, so its view is
 * read off its element, as `EditorView.findFromDOM` does (a copy of CodeMirror of our own would not be the page's).
 * Without one, the editor is focused where it stands.
 */
export function focusEditor(root: HTMLElement, at: number): void {
	const content = root.querySelector("[data-text-editor]")?.shadowRoot?.querySelector<HTMLElement>(".cm-content");
	if (!content) return;
	const view = (content as { cmTile?: { root?: { view?: View } } }).cmTile?.root?.view;
	content.focus({ preventScroll: true });
	if (view === undefined) return;
	const anchor = Math.min(at, view.state.doc.length);
	view.dispatch({ selection: { anchor }, effects: view.constructor.scrollIntoView?.(anchor, { y: "center" }) ?? [] });
}
