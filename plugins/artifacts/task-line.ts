// A Markdown task's line, and its tick as the server writes it. Apart from `markdown-source.ts`, whose parser is the
// page's alone.

/** A task's line in a source: its number, from 0, and its words. */
export type TaskLine = { readonly line: number; readonly text: string };

/** A task item's line up to its mark: in quotes and lists, `- [ ]`, `1. [x]`. */
export const TASK = /^((?:[ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]+)+\[)([ xX])(\](?=[ \t]))/;

/** `line` with its mark set to `done`; `undefined` when it is no task. */
export function marked(line: string, done: boolean): string | undefined {
	return TASK.test(line)
		? line.replace(TASK, (_all, before, _mark, after) => before + (done ? "x" : " ") + after)
		: undefined;
}

/**
 * `source` with the task on `at` set to `done`: on its line, or wherever its words went alone since. `undefined` when
 * they are gone or there twice. Its mark may have changed meanwhile: the last tick stands.
 */
export function ticked(source: string, at: TaskLine, done: boolean): string | undefined {
	const lines = source.split("\n");
	const wanted = marked(at.text, done);
	if (wanted === undefined) return undefined;
	const same = (line: string | undefined) => line !== undefined && marked(line, done) === wanted;
	const found = same(lines[at.line]) ? [at.line] : lines.flatMap((line, i) => (same(line) ? [i] : []));
	return found.length === 1 ? lines.with(found[0]!, wanted).join("\n") : undefined;
}
