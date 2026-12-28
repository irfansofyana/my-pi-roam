// A Markdown page on the page: its live text, read or edited. Read, it is rendered and follows everyone's edits; a
// writer presses anywhere in it, or Edit, to type in it. The editor shows everyone's typing and cursors at once, with
// the rendered page beside it where there is room. Every edit is kept as it is made; leaving the editor keeps a version.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { type CollabText, TextEditor, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useDeferredValue, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import styles from "./artifacts.module.css";
import { focusEditor, sourceAt } from "./caret.ts";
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

/**
 * The live page: rendered, or in the editor once `editing` says where in the source its caret starts. `onEdit` (given
 * that place) and `onTick` are there for a writer alone.
 */
export function MarkdownPage({
	text,
	editing,
	onEdit,
	onTick,
}: {
	readonly text: OpenText;
	readonly editing: number | undefined;
	readonly onEdit: ((at: number) => void) | undefined;
	readonly onTick: Tick | undefined;
}) {
	const { t } = useMessages(messages);
	const markdown = useTextNow(text.session);
	const split = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		if (editing !== undefined && split.current !== null) focusEditor(split.current, editing);
	}, [editing]);
	if (editing === undefined) return <Rendered markdown={markdown} onEdit={onEdit} onTick={onTick} />;
	return (
		<div className={styles.split} ref={split} data-artifacts-editing="">
			<TextEditor className={styles.live} label={t("source")} language="markdown" text={text} />
			<div className={styles.preview}>
				<Rendered markdown={markdown} onEdit={undefined} onTick={onTick} />
			</div>
		</div>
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
