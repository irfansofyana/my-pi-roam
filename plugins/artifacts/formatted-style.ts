// How the formatted editor looks: the rendered page's own type and spacing, measured off a sample it renders, so moving
// between reading and typing moves nothing. The sheet goes into the editor's shadow root, which page styles don't reach.

/** What is rendered, unseen, to be measured: each heading between two paragraphs, a list, a quote, code and a link. */
export const SAMPLE = [
	"a",
	"a",
	...[1, 2, 3, 4, 5, 6].flatMap((depth) => [`${"#".repeat(depth)} a`, "a"]),
	"- a\n- a",
	"> a",
	"`a` [a](https://a.example)",
].join("\n\n");

/** Sets on `root` what the sheet reads, off `sample`'s rendered `SAMPLE`. */
export function measure(root: HTMLElement, sample: HTMLElement): void {
	const set = (name: string, value: string) => root.style.setProperty(`--f-${name}`, value);
	const px = (value: number) => `${Math.max(0, Math.round(value * 100) / 100)}px`;
	const face = (name: string, element: Element) => {
		const style = getComputedStyle(element);
		set(`${name}-family`, style.fontFamily);
		set(`${name}-size`, style.fontSize);
		set(`${name}-weight`, style.fontWeight);
		set(`${name}-spacing`, style.letterSpacing);
		set(`${name}-color`, style.color);
		const line = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.4;
		set(`${name}-line`, px(line));
		return line;
	};
	const top = (element: Element) => element.getBoundingClientRect().top;
	const flow = [...sample.querySelectorAll("p, h1, h2, h3, h4, h5, h6")].filter(
		(one) => one.closest("li, blockquote") === null,
	);
	const [first, second] = flow;
	if (first === undefined || second === undefined) return;
	const line = face("p", first);
	const gap = Math.max(0, top(second) - top(first) - line);
	set("gap", px(gap));
	for (const [i, element] of flow.entries()) {
		const depth = /^H(\d)$/.exec(element.tagName)?.[1];
		const [before, after] = [flow[i - 1], flow[i + 1]];
		if (depth === undefined || before === undefined || after === undefined) continue;
		const own = face(`h${depth}`, element);
		set(`h${depth}-above`, px(top(element) - top(before) - line - gap));
		set(`h${depth}-below`, px(top(after) - top(element) - own - gap));
	}
	const [item, next] = sample.querySelectorAll("li");
	if (item !== undefined && next !== undefined) {
		set("item", px(top(next) - top(item) - line));
		set("step", px(item.getBoundingClientRect().left - first.getBoundingClientRect().left));
	}
	const code = sample.querySelector("p code");
	if (code !== null) {
		const style = getComputedStyle(code);
		set("code-family", style.fontFamily);
		set("code-size", style.fontSize);
	}
	const link = sample.querySelector("p a");
	if (link !== null) {
		const style = getComputedStyle(link);
		set("link-color", style.color);
		set("link-line", style.textDecorationLine);
	}
}

/** A face's declarations. */
const face = (name: string) =>
	`font-family: var(--f-${name}-family); font-size: var(--f-${name}-size); font-weight: var(--f-${name}-weight); ` +
	`letter-spacing: var(--f-${name}-spacing); line-height: var(--f-${name}-line); color: var(--f-${name}-color);`;

const HEADINGS = [1, 2, 3, 4, 5, 6]
	.map(
		(depth) => `
.formatted .cm-content .cm-line.f-h${depth} {
	${face(`h${depth}`)}
	padding-top: var(--f-h${depth}-above); padding-bottom: var(--f-h${depth}-below);
}
.formatted .cm-content .f-h${depth} span:not(.f-strong) { font-weight: inherit; }`,
	)
	.join("");

const STEPS = [1, 2, 3, 4, 5, 6]
	.map(
		(depth) =>
			`\n.formatted .cm-content .cm-line.f-d${depth} { padding-left: calc(var(--f-step, 24px) * ${depth}); }`,
	)
	.join("");

/** The formatted editor's sheet. */
export const STYLE = `
.cm-editor.formatted .cm-scroller { overflow-x: hidden; }
.cm-editor.formatted .cm-content {
	box-sizing: border-box; width: 100%; max-width: 792px; margin: 0 auto; padding: 20px 16px 48px; ${face("p")}
}
.formatted .cm-content .cm-line { ${face("p")} padding: 0; }
.formatted .cm-content .cm-line:not(.f-source) span:not([class*="pi-roam"], .f-number, .f-bullet) { color: inherit; }
.formatted .cm-content .cm-line.f-gap { line-height: var(--f-gap); min-height: var(--f-gap); }
.formatted .cm-content .cm-line.f-gap:only-child { line-height: var(--f-p-line); }
${HEADINGS}
.formatted .cm-content .cm-line.f-first { padding-top: 0; }
${STEPS}
.formatted .cm-content .cm-line.f-li.f-item { padding-top: var(--f-item, 0px); }
.formatted .f-bullet, .formatted .f-number, .formatted .f-task {
	display: inline-block; box-sizing: border-box; width: var(--f-step, 24px); margin-left: calc(-1 * var(--f-step, 24px));
}
.formatted .cm-content .cm-line .f-bullet, .formatted .cm-content .cm-line .f-number {
	color: var(--semantic-color-text-secondary);
}
.formatted .f-bullet { text-align: center; }
.formatted .f-number { min-width: var(--f-step, 24px); width: auto; white-space: pre; }
.formatted .f-task input { margin: 0; width: 16px; height: 16px; vertical-align: -2px; cursor: pointer; accent-color: var(--semantic-color-text-link); }
.formatted .cm-content .cm-line.f-quote {
	padding-left: 16px; border-left: 2px solid var(--semantic-color-border-secondary);
}
.formatted .f-strong { font-weight: 700; }
.formatted .f-em { font-style: italic; }
.formatted .f-struck { text-decoration: line-through; }
.formatted .cm-content .f-code, .formatted .cm-content .f-code span {
	font-family: var(--f-code-family); font-size: var(--f-code-size); color: inherit;
}
.formatted .f-code {
	background: var(--semantic-color-background-fill-secondary); border-radius: 4px; padding: 1px 4px;
}
.formatted .cm-content .cm-line:not(.f-source) .f-link, .formatted .cm-content .cm-line:not(.f-source) .f-link span {
	color: var(--f-link-color); text-decoration-line: var(--f-link-line);
}
.formatted .cm-content .cm-line.f-source {
	font-family: var(--f-code-family); font-size: 13px; line-height: 20px; padding: 0 12px;
	background: var(--semantic-color-background-fill-secondary);
}
.formatted .f-block { display: flow-root; }
`;
