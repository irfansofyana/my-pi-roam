// A Markdown page on the page: its live text, read or edited. Read, it is rendered and follows everyone's edits; a
// writer presses anywhere in it, or Edit, to type in it as it looks (`formatted.ts`), or in its source with the rendered
// page beside it where there is room. Both show everyone's typing and cursors at once. Every edit is kept as it is made;
// leaving the editor keeps a version.

import { Markdown, MarkdownBlock, MarkdownRoot } from "@earendil-works/elanor-markdown/react";
import { type CollabText, TextEditor, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useDeferredValue, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import styles from "./artifacts.module.css";
import { focusEditor, sourceAt } from "./caret.ts";
import { type Formatted, format } from "./formatted.ts";
import { measure, SAMPLE, STYLE } from "./formatted-style.ts";
import { taskLine } from "./markdown-source.ts";
import { messages } from "./messages.ts";
import type { TaskLine } from "./task-line.ts";

/** A page's live text, open. */
export type OpenText = Extract<CollabText, { readonly kind: "open" }>;

/** The page's text as shown now: each change, the reader's own or another's, draws again. */
function useTextNow(session: OpenText["session"]): string {
	return useSyncExternalStore(
		(changed) => session.follow(changed),
		() => session.text.toString(),
	);
}

/** Sets a task, on its line, to done or not; answers whether it was taken. */
export type Tick = (at: TaskLine, done: boolean) => Promise<boolean>;

/** Typing in a page: where in the source the caret starts, and whether the page shows as it looks or as its source. */
export type Typing = { readonly at: number; readonly as: "page" | "source" };

/**
 * The live page: rendered, or typed in as `editing` says. `onEdit` (given the caret's place) and `onTick` are there for
 * a writer alone; `onPlain` is told when the page can't be typed in as it looks, only as source.
 */
export function MarkdownPage({
	text,
	editing,
	onEdit,
	onTick,
	onPlain,
}: {
	readonly text: OpenText;
	readonly editing: Typing | undefined;
	readonly onEdit: ((at: number) => void) | undefined;
	readonly onTick: Tick | undefined;
	readonly onPlain: () => void;
}) {
	const markdown = useTextNow(text.session);
	if (editing === undefined) return <Rendered markdown={markdown} onEdit={onEdit} onTick={onTick} />;
	if (editing.as === "page") return <FormattedEditor text={text} at={editing.at} onPlain={onPlain} />;
	return <SourceEditor text={text} at={editing.at} markdown={markdown} onTick={onTick} />;
}

/** The source in the live editor, the rendered page beside it. */
function SourceEditor({
	text,
	at,
	markdown,
	onTick,
}: {
	readonly text: OpenText;
	readonly at: number;
	readonly markdown: string;
	readonly onTick: Tick | undefined;
}) {
	const { t } = useMessages(messages);
	const split = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		if (split.current !== null) focusEditor(split.current, at);
	}, [at]);
	return (
		<div className={styles.split} ref={split} data-artifacts-editing="source">
			<TextEditor className={styles.live} label={t("source")} language="markdown" text={text} />
			<div className={styles.preview}>
				<Rendered markdown={markdown} onEdit={undefined} onTick={onTick} />
			</div>
		</div>
	);
}

/** The live editor with its source drawn as the page looks; the blocks it draws whole are the page's own. */
function FormattedEditor({
	text,
	at,
	onPlain,
}: {
	readonly text: OpenText;
	readonly at: number;
	readonly onPlain: () => void;
}) {
	const { t } = useMessages(messages);
	const root = useRef<HTMLDivElement>(null);
	const sample = useRef<HTMLDivElement>(null);
	const [formatted, setFormatted] = useState<Formatted>();
	const plain = useEffectEvent(onPlain);
	useLayoutEffect(() => {
		if (root.current === null || sample.current === null) return;
		measure(root.current, sample.current);
		// After the editor's own effect, which made it: a child's run first.
		const made = format(root.current, STYLE);
		if (made === undefined) return plain();
		setFormatted(made);
		focusEditor(root.current, at);
		return () => made.close();
	}, [at]);
	return (
		<div className={styles.formatted} ref={root} data-artifacts-editing="page">
			<TextEditor className={styles.whole} label={t("page")} language="markdown" text={text} />
			<div className={styles.sample} ref={sample} aria-hidden="true">
				<Markdown text={SAMPLE} />
			</div>
			{formatted === undefined ? null : <DrawnBlocks formatted={formatted} />}
		</div>
	);
}

/** The blocks the editor draws whole, each in its own place there. */
function DrawnBlocks({ formatted }: { readonly formatted: Formatted }) {
	const drawn = useSyncExternalStore(formatted.follow, formatted.drawn);
	return drawn.map(({ key, element, block }) =>
		createPortal(
			<MarkdownRoot>
				<MarkdownBlock block={block} />
			</MarkdownRoot>,
			element,
			key,
		),
	);
}

/** `markdown` rendered; a press on its words, not on a control or to select them, starts an edit there. */
export function Rendered({
	markdown,
	onEdit,
	onTick,
}: {
	readonly markdown: string;
	readonly onEdit: ((at: number) => void) | undefined;
	readonly onTick: Tick | undefined;
}) {
	const { t } = useMessages(messages);
	// A run of another's typing on a long page is drawn once it settles, not at each key.
	const settled = useDeferredValue(markdown);
	// The reader's ticks until the text itself has them; a task shows as written otherwise.
	const [ticks, setTicks] = useState<Ticks>(NO_TICKS);
	const tick = async (index: number, done: boolean) => {
		const at = onTick === undefined ? undefined : taskLine(settled, index);
		if (onTick === undefined || at === undefined) return;
		const set = (change: (ticked: Map<number, boolean>) => void) =>
			setTicks((was) => {
				const next = new Map(was.of === settled ? was.ticked : []);
				change(next);
				return { of: settled, ticked: next };
			});
		set((next) => next.set(index, done));
		if (!(await onTick(at, done))) set((next) => next.delete(index));
	};
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: a shortcut; Edit in the bar is the control a keyboard uses.
		<div
			className={styles.document}
			data-artifacts-markdown=""
			data-selectable=""
			data-editable={onEdit === undefined ? undefined : ""}
			onClick={(event) => {
				if (onEdit === undefined || event.defaultPrevented) return;
				if (event.target instanceof Element && event.target.closest(CONTROLS) !== null) return;
				if (document.getSelection()?.isCollapsed === false) return;
				onEdit(sourceAt(event.currentTarget, settled, event.clientX, event.clientY));
			}}
		>
			<div className={styles.measure}>
				{settled.trim() === "" ? (
					<span className={styles.paneHint}>{t("emptyPage")}</span>
				) : (
					<Markdown
						text={settled}
						tasks={{
							ticked: ticks.of === settled ? ticks.ticked : NO_TICKS.ticked,
							onChange: (index, done) => void tick(index, done),
						}}
					/>
				)}
			</div>
		</div>
	);
}

/** Ticks on the way to the text, and the text they were made on. */
type Ticks = { readonly of: string | undefined; readonly ticked: ReadonlyMap<number, boolean> };

/** No ticks on their way. */
const NO_TICKS: Ticks = { of: undefined, ticked: new Map() };

/** What a press acts on by itself. */
const CONTROLS = "a, button, input, label, summary, select, textarea, img, svg, [role=button]";
