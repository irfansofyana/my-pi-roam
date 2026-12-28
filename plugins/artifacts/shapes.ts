// What a Markdown source looks like while it is typed in: which stretches of it are bold, a heading or hidden marks, and
// which blocks (tables, diagrams, formulas, code, pictures) are drawn whole until the caret is in them. The source is
// never changed by any of it: these are places in it, given its syntax tree and the selection. Pure, so it is testable.

import { type BlockNode, type MarkdownBlock, MarkdownBlocks, parseBlock } from "@earendil-works/elanor-markdown/core";

/** What is read of the editor's syntax tree (`@lezer/common`'s). */
export type SyntaxNode = {
	readonly name: string;
	readonly from: number;
	readonly to: number;
	readonly firstChild: SyntaxNode | null;
	readonly nextSibling: SyntaxNode | null;
};

/** A stretch of the source, drawn otherwise than written. */
export type Shape =
	/** Its line or lines take class `name`. */
	| { readonly kind: "line"; readonly from: number; readonly name: string }
	/** Its words take class `name`. */
	| { readonly kind: "mark"; readonly from: number; readonly to: number; readonly name: string }
	/** Not shown: a mark such as `**`. */
	| { readonly kind: "hidden"; readonly from: number; readonly to: number }
	/** A bullet in a list mark's place. */
	| { readonly kind: "bullet"; readonly from: number; readonly to: number }
	/** A checkbox in a task mark's place; its `[ ]` is at `mark`. */
	| {
			readonly kind: "task";
			readonly from: number;
			readonly to: number;
			readonly mark: number;
			readonly done: boolean;
	  }
	/** A whole block, drawn as its page draws it; one of the same `look` is drawn the same. */
	| {
			readonly kind: "block";
			readonly from: number;
			readonly to: number;
			readonly block: MarkdownBlock;
			readonly look: string;
	  };

/** A selection's stretch. */
type Range = { readonly from: number; readonly to: number };

/** The longest source shaped as it is typed: past it each key would wait on the parse. */
export const SHAPED_MAX = 150_000;

/** A link's definition: `[name]: address`. */
const DEFINITIONS = /^ {0,3}\[[^\]\n]+\]:.*$/gm;

/** The nodes whose words can be typed in as they look. Everything else is drawn whole, or shown as written. */
const PLAIN: ReadonlySet<string> = new Set([
	"paragraph",
	"heading",
	"list",
	"listItem",
	"blockquote",
	"text",
	"strong",
	"emphasis",
	"strikethrough",
	"inlineCode",
	"link",
	"break",
]);

/** Whether `node` and all in it can be typed in as they look. */
function plain(node: { readonly type: string; readonly children?: readonly unknown[] }): boolean {
	return PLAIN.has(node.type) && (node.children ?? []).every((child) => plain(child as typeof node));
}

/** The blocks of a source, each known to be plain or drawn; one unchanged since the last source isn't read again. */
export class Blocks {
	#read = new Map<string, "plain" | "drawn">();
	#of: string | undefined;
	#blocks: readonly { readonly block: MarkdownBlock; readonly as: "plain" | "drawn" }[] = [];

	/** The source's link definitions, as one text: a block with a link is drawn by them. */
	definitions = "";

	/** The blocks of `source`. */
	of(source: string) {
		if (this.#of === source) return this.#blocks;
		const { settled, open } = new MarkdownBlocks().update(source);
		const read = new Map<string, "plain" | "drawn">();
		this.#blocks = [...settled, ...open].map((block) => {
			const as = read.get(block.source) ?? this.#read.get(block.source) ?? readAs(parseBlock(block).nodes);
			read.set(block.source, as);
			return { block, as };
		});
		this.#read = read;
		this.definitions = (source.match(DEFINITIONS) ?? []).join("\n");
		this.#of = source;
		return this.#blocks;
	}
}

/** How a block of `nodes` is shown: one that draws nothing (a link's definition) as it is written. */
function readAs(nodes: readonly BlockNode[]): "plain" | "drawn" {
	return nodes.every((node) => plain(node as Parameters<typeof plain>[0])) ? "plain" : "drawn";
}

/** `source`'s shapes, `top` its syntax tree and `selected` where the carets are: what a caret touches shows its marks. */
export function shapesOf(source: string, top: SyntaxNode, selected: readonly Range[], blocks: Blocks): Shape[] {
	const shapes: Shape[] = [];
	const touched = (from: number, to: number) => selected.some((range) => range.from <= to && range.to >= from);
	const lineOf = (at: number) => (at === 0 ? 0 : source.lastIndexOf("\n", at - 1) + 1);
	const lineEnd = (at: number) => {
		const end = source.indexOf("\n", at);
		return end < 0 ? source.length : end;
	};
	/** Gives class `name` to every line from `from` to `to`. */
	const lines = (from: number, to: number, name: string) => {
		for (let at = lineOf(from); at <= to; at = lineEnd(at) + 1) {
			shapes.push({ kind: "line", from: at, name });
			if (lineEnd(at) === source.length) break;
		}
	};
	const hidden = (from: number, to: number) => {
		if (to > from) shapes.push({ kind: "hidden", from, to });
	};
	/** Past the one space after a mark ending at `at`. */
	const pastSpace = (at: number) => (source[at] === " " ? at + 1 : at);

	/** The shapes of a plain block's `node`, `depth` lists in. */
	const visit = (node: SyntaxNode, depth: number): void => {
		const { name, from, to } = node;
		const inside = (deeper = depth) => {
			for (let child = node.firstChild; child !== null; child = child.nextSibling) visit(child, deeper);
		};
		/** Hides `node`'s own marks named in `names`, unless a caret touches it. */
		const hideMarks = (...names: readonly string[]) => {
			if (touched(from, to)) return;
			for (let child = node.firstChild; child !== null; child = child.nextSibling)
				if (names.includes(child.name)) hidden(child.from, child.to);
		};
		const heading = /^(?:ATX|Setext)Heading(\d)$/.exec(name);
		if (heading !== null) {
			lines(from, from, `h${heading[1]}${from === 0 ? " first" : ""}`);
			const mark = node.firstChild;
			if (name.startsWith("ATX") && mark?.name === "HeaderMark" && !touched(lineOf(from), lineEnd(from))) {
				let end = mark.to;
				while (source[end] === " ") end += 1;
				hidden(mark.from, end);
			}
			inside();
			return;
		}
		switch (name) {
			case "StrongEmphasis":
			case "Emphasis":
				shapes.push({ kind: "mark", from, to, name: name === "Emphasis" ? "em" : "strong" });
				hideMarks("EmphasisMark");
				inside();
				return;
			case "InlineCode":
				shapes.push({ kind: "mark", from, to, name: "code" });
				hideMarks("CodeMark");
				return;
			case "Escape":
				if (!touched(from, to)) hidden(from, from + 1);
				return;
			case "Autolink":
				shapes.push({ kind: "mark", from, to, name: "link" });
				hideMarks("LinkMark");
				return;
			case "Link": {
				// Only one with its address: `[words]` alone may be no link at all.
				let address = false;
				for (let child = node.firstChild; child !== null; child = child.nextSibling)
					if (child.name === "URL") address = true;
				if (address) {
					shapes.push({ kind: "mark", from, to, name: "link" });
					if (!touched(from, to)) {
						// From `](` on, all is the address's: its title and the spaces between them too.
						let words: SyntaxNode | undefined;
						for (let child = node.firstChild; child !== null; child = child.nextSibling)
							if (child.name === "LinkMark" && source[child.from] === "]") words = child;
						hidden(from, from + 1);
						if (words !== undefined) hidden(words.from, to);
					}
				}
				inside();
				return;
			}
			case "Blockquote":
				lines(from, to, "quote");
				inside();
				return;
			case "QuoteMark":
				if (!touched(lineOf(from), lineEnd(from))) hidden(from, pastSpace(to));
				return;
			case "BulletList":
			case "OrderedList":
				for (let child = node.firstChild; child !== null; child = child.nextSibling) {
					// The list's first line is spaced as any block's.
					if (child.name === "ListItem") item(child, depth + 1, depth === 0 && child.from === from);
					visit(child, depth + 1);
				}
				return;
			default:
				inside();
				return;
		}
	};

	/** A list item's lines, stepped in `depth`, and its mark: a bullet, its number, or a checkbox. */
	const item = (node: SyntaxNode, depth: number, first: boolean) => {
		const mark = node.firstChild;
		if (mark?.name !== "ListMark") return;
		const start = lineOf(mark.from);
		// An item in an item's first line (`- - a`) shares its line: it stays as written.
		if (source.slice(start, mark.from).trim() !== "") return;
		const end = node.to;
		for (let at = start; at <= end; at = lineEnd(at) + 1) {
			const text = source.slice(at, lineEnd(at));
			const space = /^[ \t]*/.exec(text)![0].length;
			const own = at === start;
			// A nested item's lines are its own.
			if (own || !nestedAt(node, at + space)) {
				shapes.push({ kind: "line", from: at, name: `li${own && !first ? " item" : ""} d${Math.min(depth, 6)}` });
				hidden(at, at + space);
			}
			if (lineEnd(at) === source.length) break;
		}
		const task = /^[ \t]+\[([ xX])\][ \t]/.exec(source.slice(mark.to, lineEnd(mark.to)));
		const past = pastSpace(mark.to);
		if (task !== null) {
			const at = mark.to + task[0].indexOf("[");
			const to = at + 4;
			if (task[1] !== " ") shapes.push({ kind: "line", from: start, name: "done" });
			shapes.push({ kind: "task", from: mark.from, to, mark: at, done: task[1] !== " " });
		} else if (/\d/.test(source[mark.from]!))
			shapes.push({ kind: "mark", from: mark.from, to: past, name: "number" });
		else shapes.push({ kind: "bullet", from: mark.from, to: past });
	};

	/** Struck words, which the editor's tree doesn't know: outside code. */
	const struck = (from: number, to: number, codes: readonly Range[]) => {
		for (const found of source.slice(from, to).matchAll(/~~(?=\S)([^\n]*?\S)~~/g)) {
			const at = from + found.index;
			const end = at + found[0].length;
			if (codes.some((code) => code.from < end && code.to > at)) continue;
			shapes.push({ kind: "mark", from: at, to: end, name: "struck" });
			if (touched(at, end)) continue;
			hidden(at, at + 2);
			hidden(end - 2, end);
		}
	};

	const over: Range[] = [];
	let node = top.firstChild;
	for (const { block, as } of blocks.of(source)) {
		const until = block.start + block.source.length;
		const lead = /^(?:[ \t]*\n)*/.exec(block.source)![0].length;
		const from = block.start + lead;
		const to = block.start + block.source.trimEnd().length;
		if (to <= from) continue;
		const inBlock: SyntaxNode[] = [];
		for (; node !== null && node.from < until; node = node.nextSibling) inBlock.push(node);
		const codes: Range[] = [];
		// Raw HTML has marks the caret would have to be shown: such a block is drawn whole.
		let html = false;
		const look = (one: SyntaxNode) => {
			if (one.name === "HTMLTag" || one.name === "HTMLBlock" || one.name === "Entity") html = true;
			if (one.name === "InlineCode") codes.push(one);
			for (let child = one.firstChild; child !== null; child = child.nextSibling) look(child);
		};
		for (const one of inBlock) look(one);
		if (as === "plain" && !html) {
			for (const one of inBlock) visit(one, 0);
			struck(from, to, codes);
			continue;
		}
		// Its blank lines are its own.
		over.push({ from, to });
		if (touched(from, to)) lines(from, to, "source");
		else shapes.push({ kind: "block", from, to, block, look: `${source.slice(from, to)}\n${blocks.definitions}` });
	}
	// The editor's tree and the page's blocks may part ways: a paragraph of the one running on into a table of the other.
	const own = shapes.filter((shape) => shape.kind === "block" || !within(over, shape.from) || isSource(shape));
	// A blank line stands for the space between two blocks.
	for (let at = 0; at <= source.length; at = lineEnd(at) + 1) {
		if (!within(over, at) && source.slice(at, lineEnd(at)).trim() === "")
			own.push({ kind: "line", from: at, name: "gap" });
		if (lineEnd(at) === source.length) break;
	}
	return own;
}

/** Whether `shape` shows a line of a drawn block as its source. */
const isSource = (shape: Shape) => shape.kind === "line" && shape.name === "source";

/** Whether `at` is in one of `ranges`, which are in order. */
function within(ranges: readonly Range[], at: number): boolean {
	let [low, high] = [0, ranges.length];
	while (low < high) {
		const middle = (low + high) >> 1;
		if (ranges[middle]!.to < at) low = middle + 1;
		else high = middle;
	}
	return low < ranges.length && ranges[low]!.from <= at;
}

/** Whether `at` is in a list inside item `node`. */
function nestedAt(node: SyntaxNode, at: number): boolean {
	for (let child = node.firstChild; child !== null; child = child.nextSibling)
		if ((child.name === "BulletList" || child.name === "OrderedList") && child.from <= at && at < child.to)
			return true;
	return false;
}
