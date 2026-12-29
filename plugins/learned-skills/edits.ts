// A proposed change to a skill as edits of its body, replayed on the body there is when a person looks or approves, so
// one approved change never undoes another; and the lines two bodies differ in, for the review.

/** One edit: `oldText`, which occurs once in the body, becomes `newText`. */
export type Edit = { readonly oldText: string; readonly newText: string };

/** `body` after `edits`, one after another; `undefined` when one's `oldText` doesn't occur exactly once there. */
export function applyEdits(body: string, edits: readonly Edit[]): string | undefined {
	let now = body;
	for (const { oldText, newText } of edits) {
		const first = now.indexOf(oldText);
		if (first < 0 || now.indexOf(oldText, first + 1) >= 0) return undefined;
		now = `${now.slice(0, first)}${newText}${now.slice(first + oldText.length)}`;
	}
	return now.trim();
}

/** A line of a diff: kept, taken away or put in; `gap` stands for the unchanged lines left out there. */
export type DiffLine = { readonly kind: "same" | "was" | "now" | "gap"; readonly text: string };

/** The most line pairs compared one by one; past it, the changed middle shows as all taken away and all put in. */
const PAIRS_MAX = 1_000_000;

/** The lines `was` and `now` differ in, each change with `context` unchanged lines around it. */
export function diffLines(was: string, now: string, context = 2): readonly DiffLine[] {
	const a = was.split("\n");
	const b = now.split("\n");
	let head = 0;
	while (head < a.length && head < b.length && a[head] === b[head]) head++;
	let tail = 0;
	while (tail < a.length - head && tail < b.length - head && a.at(-1 - tail) === b.at(-1 - tail)) tail++;
	const line = (kind: DiffLine["kind"]) => (text: string) => ({ kind, text });
	const all: readonly DiffLine[] = [
		...a.slice(0, head).map(line("same")),
		...middle(a.slice(head, a.length - tail), b.slice(head, b.length - tail)),
		...a.slice(a.length - tail).map(line("same")),
	];
	const near = all.map(() => false);
	all.forEach((one, at) => {
		if (one.kind === "same") return;
		for (let i = Math.max(0, at - context); i <= Math.min(all.length - 1, at + context); i++) near[i] = true;
	});
	return all.flatMap((one, at) => {
		if (near[at]) return [one];
		return at === 0 || near[at - 1] ? [{ kind: "gap", text: "" } as const] : [];
	});
}

/** The diff of `a` and `b` by their longest common lines. */
function middle(a: readonly string[], b: readonly string[]): readonly DiffLine[] {
	const lines: DiffLine[] = [];
	if (a.length * b.length > PAIRS_MAX) {
		for (const text of a) lines.push({ kind: "was", text });
		for (const text of b) lines.push({ kind: "now", text });
		return lines;
	}
	// `common[i][j]`: how many lines `a` from `i` and `b` from `j` have in common.
	const common = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			common[i]![j] = a[i] === b[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
		}
	}
	let i = 0;
	let j = 0;
	while (i < a.length || j < b.length) {
		if (i < a.length && j < b.length && a[i] === b[j]) {
			lines.push({ kind: "same", text: a[i]! });
			i++;
			j++;
		} else if (j >= b.length || (i < a.length && common[i + 1]![j]! >= common[i]![j + 1]!)) {
			lines.push({ kind: "was", text: a[i++]! });
		} else {
			lines.push({ kind: "now", text: b[j++]! });
		}
	}
	return lines;
}
