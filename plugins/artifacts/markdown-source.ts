// Where what a reader presses in a rendered Markdown page is in its source: a task's line, a word's place. The renderer
// keeps no positions, so both are found from the source itself. The page's alone: the server has no parser.

import { parse } from "@earendil-works/elanor-markdown/core";
import { marked, TASK, type TaskLine } from "./task-line.ts";

/** Whether each task of `source` is done, by its index as the renderer counts. */
function tasksOf(source: string): ReadonlyMap<number, boolean> {
	const found = new Map<number, boolean>();
	const visit = (nodes: readonly unknown[]) => {
		for (const node of nodes as readonly {
			task?: { checked: boolean; index: number } | null;
			children?: unknown[];
		}[]) {
			if (node.task) found.set(node.task.index, node.task.checked);
			if (node.children) visit(node.children);
		}
	};
	visit(parse(source));
	return found;
}

/**
 * The line of task `index` of `source`. A line may only look like a task (in a code block), so the one is taken whose
 * turned mark turns that task and no other.
 */
export function taskLine(source: string, index: number): TaskLine | undefined {
	const lines = source.split("\n");
	const looks = lines.flatMap((text, line) => (TASK.test(text) ? [{ line, text }] : []));
	const was = tasksOf(source);
	const done = was.get(index);
	if (done === undefined) return undefined;
	// Without code blocks the first try is the one.
	const first = looks[index];
	const order = first === undefined ? looks : [first, ...looks.filter((look) => look !== first)];
	return order.find(({ line, text }) => {
		const now = tasksOf(lines.with(line, marked(text, !done)!).join("\n"));
		return now.size === was.size && [...now].every(([at, is]) => is === (at === index ? !done : was.get(at)));
	});
}

/** How far on a word is looked for: past a long link or picture address, short of the same word pages later. */
const REACH = 4000;

/**
 * Where in `source` the reader is after reading `words` in order: each is found after the one before. One the renderer
 * wrote otherwise is passed over, and the next looked for further on.
 */
export function placeOf(source: string, words: readonly string[]): number {
	let at = 0;
	let reach = REACH;
	for (const word of words) {
		const found = source.slice(at, at + reach).indexOf(word);
		if (found < 0) {
			reach *= 2;
			continue;
		}
		at += found + word.length;
		reach = REACH;
	}
	return at;
}
