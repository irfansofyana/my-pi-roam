// The live editor's own CodeMirror, reached through its element: `TextEditor` takes no extension and no place to start
// at, and a copy of CodeMirror of our own would not be the one its documents and change sets are of. What is used is
// CodeMirror's documented API; only the way to its view and classes isn't, so all of it is here, and whoever asks does
// without when it isn't found.

import type { SyntaxNode } from "./shapes.ts";

/** A decoration, or a set of them: only ever handed back to the editor. */
type Opaque = { readonly opaque?: never };
/** A decoration ready to be placed. */
type Placeable = { range(from: number, to?: number): Opaque };

/** CodeMirror's `Decoration`: what makes decorations. */
export type Decorations = {
	readonly none: Opaque;
	mark(spec: { class: string }): Placeable;
	line(spec: { class: string }): Placeable;
	replace(spec: { widget?: Widget; block?: boolean }): Placeable;
	set(ranges: readonly Opaque[], sort: boolean): Opaque;
};

/** What stands in for a stretch of the source (`WidgetType`, whose class can't be reached: its members, all of them). */
export abstract class Widget {
	readonly estimatedHeight: number = -1;
	readonly lineBreaks = 0;
	readonly isHidden = false;
	readonly editable = false;
	abstract toDOM(view: View): HTMLElement;
	/** Whether `other`, of the same class, looks the same: its element is kept. */
	abstract eq(other: this): boolean;
	compare(other: Widget): boolean {
		return this === other || (this.constructor === other.constructor && this.eq(other as this));
	}
	updateDOM(_dom: HTMLElement, _view: View): boolean {
		return false;
	}
	ignoreEvent(_event: Event): boolean {
		return true;
	}
	coordsAt(): null {
		return null;
	}
	destroy(_dom: HTMLElement): void {}
}

/** What is used of a state. */
export type State = {
	readonly doc: { readonly length: number; toString(): string };
	readonly selection: {
		readonly main: { readonly anchor: number; readonly head: number; readonly from: number; readonly to: number };
		readonly ranges: readonly { readonly from: number; readonly to: number }[];
	};
	readonly readOnly: boolean;
	facet(facet: unknown): readonly unknown[];
	update(spec: { changes: { from: number; insert: string } }): { readonly state: State };
};

/** A facet, as far as it is used. */
type Facet = { of(value: unknown): Opaque; compute(on: readonly string[], get: (state: State) => unknown): Opaque };

/** CodeMirror's `EditorView`, the class. */
type ViewClass = {
	new (config: { state: State }): View;
	scrollIntoView(at: number, options?: { y: "center" | "nearest" }): object;
	readonly decorations: Facet;
	readonly updateListener: Facet;
	readonly editorAttributes: Facet;
};

/** What is used of a view. */
export type View = {
	readonly state: State;
	readonly constructor: ViewClass;
	readonly dom: HTMLElement;
	dispatch(change: {
		changes?: readonly { from: number; to: number; insert: string }[];
		selection?: { anchor: number; head?: number };
		effects?: unknown;
		scrollIntoView?: boolean;
		userEvent?: string;
	}): void;
	posAtDOM(node: Node): number;
	moveVertically(
		from: State["selection"]["main"],
		forward: boolean,
	): { readonly head: number; readonly from: number; readonly to: number };
	focus(): void;
	requestMeasure(): void;
	destroy(): void;
};

/** The editor's typed-in element in `root`. */
export function contentOf(root: HTMLElement): HTMLElement | undefined {
	return root.querySelector("[data-text-editor]")?.shadowRoot?.querySelector<HTMLElement>(".cm-content") ?? undefined;
}

/** The view of the editor in `root`, as `EditorView.findFromDOM` finds it. */
export function editorView(root: HTMLElement): View | undefined {
	return (contentOf(root) as { cmTile?: { root?: { view?: View } } } | undefined)?.cmTile?.root?.view;
}

/** A syntax tree: the same object while nothing more is parsed. Its top is made anew at each look. */
type Tree = { readonly topNode: SyntaxNode };

/** `state`'s syntax tree as far as it is parsed: what `syntaxTree` answers, read off the language's field. */
export function treeOf(state: State): Tree | undefined {
	for (const value of (state as unknown as { values?: readonly unknown[] }).values ?? []) {
		const tree = (value as { tree?: Partial<Tree> } | null | undefined)?.tree;
		if (tree?.topNode !== undefined) return tree as Tree;
	}
	return undefined;
}

/** CodeMirror's `Decoration`, once found: one for the page's life. */
let found: Decorations | undefined;

/**
 * CodeMirror's `Decoration`, taken from a decoration the editor's own highlighter makes, in a view of a copy of its state
 * that starts with a heading: nobody sees it, and it touches neither the editor nor its text.
 */
export function decorationsOf(view: View): Decorations | undefined {
	if (found !== undefined) return found;
	const View = view.constructor;
	const probe = new View({ state: view.state.update({ changes: { from: 0, insert: "# a\n\n" } }).state });
	try {
		for (const given of probe.state.facet(View.decorations)) {
			const set = typeof given === "function" ? given(probe) : given;
			const { value } = (set as { iter(): { value: object | null } }).iter();
			if (value === null) continue;
			const made = Object.getPrototypeOf(value.constructor) as Partial<Decorations>;
			if (made.mark && made.line && made.replace && made.set) {
				found = made as Decorations;
				return found;
			}
		}
	} finally {
		probe.destroy();
	}
	return undefined;
}

/** Adds `extensions` to the editor of `view`. */
export function extend(view: View, extensions: readonly unknown[]): void {
	// `StateEffect.appendConfig`, off the class of an effect the view's own class makes.
	const effects = view.constructor.scrollIntoView(0).constructor as unknown as {
		appendConfig: { of(value: unknown): unknown };
	};
	view.dispatch({ effects: effects.appendConfig.of(extensions) });
}
