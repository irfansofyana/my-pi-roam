// Typing in a Markdown page as it looks: the live editor, its source drawn formatted (`shapes.ts`). Marks show only
// where the caret is, and a table, diagram, formula, code block or picture is drawn whole until the caret goes in. The
// text is the source all along, so nothing untouched is ever written anew, and everyone's edits merge as in the source.

import { sourceAt } from "./caret.ts";
import {
	type Decorations,
	decorationsOf,
	editorView,
	extend,
	type State,
	treeOf,
	type View,
	Widget,
} from "./editor-view.ts";
import { Blocks, SHAPED_MAX, type Shape, shapesOf } from "./shapes.ts";

/** A block drawn whole: its element, which the page fills, and its words, by which it is told from another. */
export type Drawn = { readonly key: string; readonly element: HTMLElement; readonly block: BlockShape["block"] };
type BlockShape = Extract<Shape, { readonly kind: "block" }>;

/** The editor of a page, formatted. */
export type Formatted = {
	/** The blocks drawn whole now. */
	drawn(): readonly Drawn[];
	/** Tells `changed` when they are others; answers how to stop. */
	follow(changed: () => void): () => void;
	/** Ends what outlives the editor. */
	close(): void;
};

/** Draws the live editor in `root` formatted; `undefined` when it can't be, and the source shows as it is. */
export function format(root: HTMLElement, style: string): Formatted | undefined {
	const view = editorView(root);
	const host = root.querySelector<HTMLElement>("[data-text-editor]");
	if (view === undefined || host?.shadowRoot === null || host === null) return undefined;
	const source = view.state.doc.toString();
	if (source.length > SHAPED_MAX || source.includes("\r")) return undefined;
	const sheet = new CSSStyleSheet();
	sheet.replaceSync(style);
	const slots = new Slots(host, () => view.requestMeasure());
	try {
		const make = decorationsOf(view);
		if (make === undefined || treeOf(view.state) === undefined) return undefined;
		const View = view.constructor;
		const blocks = new Blocks();
		let tree = treeOf(view.state);
		// Made once before it is in the editor, so what fails, fails here.
		decorated(view.state, make, blocks, slots);
		const shaped = (state: State) => {
			try {
				return decorated(state, make, blocks, slots);
			} catch (error) {
				// Typing goes on, in the source as written: an error here would stop the editor.
				console.warn("artifacts: the page shows as source", error);
				return make.none;
			}
		};
		extend(view, [
			View.editorAttributes.of({ class: "formatted" }),
			View.decorations.compute(["doc", "selection"], shaped),
			View.updateListener.of((update: { state: State; docChanged: boolean }) => {
				const now = treeOf(update.state);
				if (now === tree) return;
				tree = now;
				// A long page is parsed on after the change: what came of it is drawn as the selection is set again.
				if (!update.docChanged)
					queueMicrotask(() => {
						if (!view.dom.isConnected) return;
						const { anchor, head } = view.state.selection.main;
						view.dispatch({ selection: { anchor, head } });
					});
			}),
		]);
		// Before the editor's own keys, and away from the page's, one of which may take the focus.
		view.dom.addEventListener(
			"keydown",
			(event) => {
				if (event.isComposing || !(intoBlock(event, view, slots.places) || around(event, view))) return;
				event.preventDefault();
				event.stopPropagation();
			},
			{ capture: true },
		);
		host.shadowRoot.adoptedStyleSheets = [...host.shadowRoot.adoptedStyleSheets, sheet];
	} catch (error) {
		slots.close();
		console.warn("artifacts: the page is typed in as source", error);
		return undefined;
	}
	return slots;
}

/** `state`'s decorations. */
function decorated(state: State, make: Decorations, blocks: Blocks, slots: Slots) {
	const tree = treeOf(state);
	const source = state.doc.toString();
	// Grown past the bound while typed in: as written from here on.
	if (tree === undefined || source.length > SHAPED_MAX) return make.none;
	/** What draws `shape`. */
	const drawing = (shape: Shape) => {
		switch (shape.kind) {
			case "line":
				return make.line({ class: classes(shape.name) }).range(shape.from);
			case "mark":
				return make.mark({ class: classes(shape.name) }).range(shape.from, shape.to);
			case "hidden":
				return make.replace({}).range(shape.from, shape.to);
			case "bullet":
				return make.replace({ widget: BULLET }).range(shape.from, shape.to);
			case "task":
				return make.replace({ widget: new Task(shape.done, state.readOnly) }).range(shape.from, shape.to);
			default:
				return make.replace({ widget: new Block(shape, slots), block: true }).range(shape.from, shape.to);
		}
	};
	const shapes = shapesOf(source, tree.topNode, state.selection.ranges, blocks);
	slots.places = shapes.filter((shape) => shape.kind === "block");
	return make.set(shapes.map(drawing), true);
}

/** A shape's name as classes of the editor's sheet. */
function classes(name: string): string {
	return name.replace(/\S+/g, "f-$&");
}

/** A list's bullet. */
class Bullet extends Widget {
	toDOM() {
		const mark = document.createElement("span");
		mark.className = "f-bullet";
		mark.textContent = "•";
		return mark;
	}
	eq() {
		return true;
	}
}
const BULLET = new Bullet();

/** A task's checkbox: a press writes its mark, as typing it would. */
class Task extends Widget {
	readonly done: boolean;
	readonly readOnly: boolean;
	constructor(done: boolean, readOnly: boolean) {
		super();
		this.done = done;
		this.readOnly = readOnly;
	}
	eq(other: Task) {
		return other.done === this.done && other.readOnly === this.readOnly;
	}
	toDOM(view: View) {
		const holder = document.createElement("span");
		holder.className = "f-task";
		const box = document.createElement("input");
		box.type = "checkbox";
		box.checked = this.done;
		box.disabled = this.readOnly;
		box.addEventListener("click", (event) => {
			event.preventDefault();
			const at = view.posAtDOM(holder);
			const mark = /\[([ xX])\]/.exec(view.state.doc.toString().slice(at, at + 40));
			if (mark === null) return;
			const from = at + mark.index + 1;
			view.dispatch({ changes: [{ from, to: from + 1, insert: mark[1] === " " ? "x" : " " }], userEvent: "input" });
		});
		holder.append(box);
		return holder;
	}
}

/** A block drawn whole, in the page rather than in the editor's shadow, where the page's styles don't reach. */
class Block extends Widget {
	readonly shape: BlockShape;
	readonly slots: Slots;
	constructor(shape: BlockShape, slots: Slots) {
		super();
		this.shape = shape;
		this.slots = slots;
	}
	/** Kept as it stands while what it shows is the same: a diagram isn't drawn again at each key. */
	eq(other: Block) {
		return other.shape.look === this.shape.look;
	}
	toDOM(view: View) {
		const holder = document.createElement("div");
		holder.className = "f-block";
		holder.append(this.slots.open(this.shape.block, holder, view));
		return holder;
	}
	override destroy(dom: HTMLElement) {
		this.slots.shut(dom);
	}
}

/** The page's elements shown in the editor's blocks, each through a slot of its own. */
class Slots implements Formatted {
	readonly #host: HTMLElement;
	readonly #open = new Map<HTMLElement, Drawn>();
	readonly #told = new Set<() => void>();
	readonly #sizes: ResizeObserver;
	/** Where the blocks drawn whole are. */
	places: readonly BlockShape[] = [];
	#list: readonly Drawn[] = [];
	#count = 0;
	#telling = false;

	constructor(host: HTMLElement, resized: () => void) {
		this.#host = host;
		// A diagram or a picture is drawn after its block: the editor measures again.
		this.#sizes = new ResizeObserver(resized);
	}

	/** An element of the page for `block`, shown where the slot answered stands in `holder`. */
	open(block: BlockShape["block"], holder: HTMLElement, view: View): HTMLSlotElement {
		this.#count += 1;
		const key = `block-${this.#count}`;
		const element = document.createElement("div");
		element.slot = key;
		element.dataset.artifactsBlock = "";
		element.addEventListener("mousedown", (event) => {
			if (event.button !== 0 || (event.target as Element).closest(CONTROLS) !== null) return;
			// The caret goes in where it is pressed, and the block shows its source.
			event.preventDefault();
			const { source } = block;
			const from = view.posAtDOM(holder);
			const lead = source.length - source.trimStart().length;
			const at = Math.max(0, sourceAt(element, source, event.clientX, event.clientY) - lead);
			view.focus();
			view.dispatch({
				selection: { anchor: Math.min(from + at, from + source.trim().length) },
				scrollIntoView: true,
			});
		});
		this.#host.append(element);
		this.#sizes.observe(element);
		this.#open.set(holder, { key, element, block });
		this.#tell();
		const slot = document.createElement("slot");
		slot.name = key;
		return slot;
	}

	/** Its block is drawn no more. */
	shut(holder: HTMLElement): void {
		const drawn = this.#open.get(holder);
		if (drawn === undefined) return;
		this.#open.delete(holder);
		this.#sizes.unobserve(drawn.element);
		this.#tell(() => drawn.element.remove());
	}

	drawn = () => this.#list;

	follow = (changed: () => void) => {
		this.#told.add(changed);
		return () => this.#told.delete(changed);
	};

	close(): void {
		this.#sizes.disconnect();
		for (const { element } of this.#open.values()) element.remove();
		this.#open.clear();
	}

	/** Tells the page once the editor is done with its change; `after` once the page is told. */
	#tell(after?: () => void): void {
		if (after !== undefined) queueMicrotask(() => queueMicrotask(after));
		if (this.#telling) return;
		this.#telling = true;
		queueMicrotask(() => {
			this.#telling = false;
			this.#list = [...this.#open.values()];
			for (const changed of this.#told) changed();
		});
	}
}

/** What a press on a drawn block acts on by itself. */
const CONTROLS = "a, button, input, summary, [role=button]";

/** The marks Ctrl or Cmd with a key puts around the words selected, or takes off. */
const AROUND: Readonly<Record<string, string>> = { b: "**", i: "*", e: "`" };

/** An arrow up or down into a block drawn whole, which the editor would pass over: the caret goes in. */
function intoBlock(event: KeyboardEvent, view: View, blocks: readonly BlockShape[]): boolean {
	const down = event.key === "ArrowDown";
	if (!down && event.key !== "ArrowUp") return false;
	if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
	const { main } = view.state.selection;
	if (main.from !== main.to) return false;
	const to = view.moveVertically(main, down).head;
	const passed = blocks.filter((block) =>
		down ? block.from > main.head && block.to <= to : block.to < main.head && block.from >= to,
	);
	// The nearest one.
	const block = down ? passed[0] : passed.at(-1);
	if (block === undefined) return false;
	const source = view.state.doc.toString();
	view.dispatch({
		selection: { anchor: down ? block.from : source.lastIndexOf("\n", block.to - 1) + 1 },
		scrollIntoView: true,
	});
	return true;
}

/** Bold, italic and code by key. */
function around(event: KeyboardEvent, view: View): boolean {
	const mark = AROUND[event.key.toLowerCase()];
	if (mark === undefined || event.altKey || event.shiftKey || event.ctrlKey === event.metaKey) return false;
	if (view.state.readOnly) return false;
	const { from, to } = view.state.selection.main;
	const source = view.state.doc.toString();
	const { length } = mark;
	// `*` beside another `*` is bold's, not italic's.
	const marked =
		source.slice(from - length, from) === mark &&
		source.slice(to, to + length) === mark &&
		(mark !== "*" || source[from - 2] !== "*" || source[from - 3] === "*");
	if (marked)
		view.dispatch({
			changes: [
				{ from: from - length, to: from, insert: "" },
				{ from: to, to: to + length, insert: "" },
			],
			selection: { anchor: from - length, head: to - length },
		});
	else
		view.dispatch({
			changes: [
				{ from, to: from, insert: mark },
				{ from: to, to, insert: mark },
			],
			selection: { anchor: from + length, head: to + length },
		});
	return true;
}
