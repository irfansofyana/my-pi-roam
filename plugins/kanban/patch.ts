// A unified diff read into what the page draws: each file's lines with their numbers on both sides, and those lines
// paired for the side-by-side view. Pure, so the rules are one test (`test/patch.test.ts`).

/** One line of a file's diff. `old` and `new` are its numbers before and after; a hunk's head has neither. */
export type PatchLine = {
	readonly kind: "same" | "add" | "del" | "hunk";
	readonly text: string;
	readonly old?: number;
	readonly new?: number;
};

/** One file's diff. `from`: the name it had, when it was renamed. */
export type FilePatch = {
	readonly path: string;
	readonly from: string | undefined;
	readonly change: "added" | "deleted" | "renamed" | "edited";
	readonly lines: readonly PatchLine[];
};

/** Every file of `patch` by its path now (a deleted one by the path it had). */
export function readPatch(patch: string): ReadonlyMap<string, FilePatch> {
	const files = new Map<string, FilePatch>();
	for (const part of patch.split(/^(?=diff --git )/m)) {
		const file = part.startsWith("diff --git ") ? readFile(part) : undefined;
		if (file !== undefined) files.set(file.path, file);
	}
	return files;
}

function readFile(part: string): FilePatch | undefined {
	const texts = part.split("\n");
	if (texts.at(-1) === "") texts.pop();
	const first = texts.findIndex((text) => text.startsWith("@@"));
	const head = first < 0 ? texts : texts.slice(0, first);
	const said = (start: string) => head.find((text) => text.startsWith(start))?.slice(start.length);
	const from = said("rename from ");
	// Git ends a name with spaces in it by a tab.
	const named = (said("+++ b/") ?? said("--- a/"))?.replace(/\t$/, "");
	// With neither (a binary file, a new mode) the first line has the name twice: `a/NAME b/NAME`.
	const twice = texts[0]!.slice("diff --git a/".length);
	const path = said("rename to ") ?? named ?? twice.slice(0, (twice.length - " b/".length) / 2);
	if (path === "") return undefined;
	const added = head.some((text) => text.startsWith("new file"));
	const deleted = head.some((text) => text.startsWith("deleted file"));
	return {
		path,
		from,
		change: added ? "added" : deleted ? "deleted" : from === undefined ? "edited" : "renamed",
		lines: first < 0 ? [] : readLines(texts.slice(first)),
	};
}

function readLines(texts: readonly string[]): readonly PatchLine[] {
	const lines: PatchLine[] = [];
	let old = 0;
	let now = 0;
	for (const text of texts) {
		const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(text);
		if (hunk !== null) {
			old = Number(hunk[1]);
			now = Number(hunk[2]);
			lines.push({ kind: "hunk", text: hunk[3] ?? "", old, new: now });
		} else if (text.startsWith("+")) {
			lines.push({ kind: "add", text: text.slice(1), new: now });
			now += 1;
		} else if (text.startsWith("-")) {
			lines.push({ kind: "del", text: text.slice(1), old });
			old += 1;
		} else if (!text.startsWith("\\")) {
			lines.push({ kind: "same", text: text.slice(1), old, new: now });
			old += 1;
			now += 1;
		}
	}
	return lines;
}

/** A row of the side-by-side view: indexes into a file's lines. A line on both sides has the same index twice. */
export type SideRow = { readonly left: number | undefined; readonly right: number | undefined };

/** `lines` side by side: what stayed on both, removals beside the additions that took their place. */
export function sideRows(lines: readonly PatchLine[]): readonly SideRow[] {
	const rows: SideRow[] = [];
	let removed: number[] = [];
	let added: number[] = [];
	const flush = () => {
		for (let at = 0; at < Math.max(removed.length, added.length); at += 1) {
			rows.push({ left: removed[at], right: added[at] });
		}
		removed = [];
		added = [];
	};
	lines.forEach((line, index) => {
		if (line.kind === "del") {
			// A removal after additions starts another change.
			if (added.length > 0) flush();
			removed.push(index);
		} else if (line.kind === "add") added.push(index);
		else {
			flush();
			rows.push({ left: index, right: index });
		}
	});
	flush();
	return rows;
}

/** Lines of a file a person speaks of: from `from` to `line` on one side of the change. */
export type Span = { readonly side: "old" | "new"; readonly from: number; readonly line: number };

/**
 * What the lines at `a` to `b` (indexes, either way round) are called: by their numbers now, or, where all that is there
 * was removed, by the numbers they had. Undefined for a hunk's head alone.
 */
export function spanOf(lines: readonly PatchLine[], a: number, b: number): Span | undefined {
	const taken = lines.slice(Math.min(a, b), Math.max(a, b) + 1);
	const removed = taken.some((each) => each.kind === "del") && !taken.some((each) => each.kind === "add");
	const side = removed ? "old" : "new";
	const numbers = taken
		.filter((each) => (removed ? each.kind === "del" : each.kind === "add" || each.kind === "same"))
		.map((each) => each[side]!);
	return numbers.length === 0 ? undefined : { side, from: numbers[0]!, line: numbers.at(-1)! };
}
