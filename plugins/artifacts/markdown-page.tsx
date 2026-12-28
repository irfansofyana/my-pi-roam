// A Markdown page on the page: its live text, read or edited. Read, it is rendered and follows everyone's edits; a
// writer presses anywhere in it, or Edit, to type in it. The editor shows everyone's typing and cursors at once, with
// the rendered page beside it where there is room. Every edit is kept as it is made; leaving the editor keeps a version.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { type CollabText, TextEditor, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useDeferredValue, useSyncExternalStore } from "react";
import styles from "./artifacts.module.css";
import { messages } from "./messages.ts";

/** A page's live text, open. */
export type OpenText = Extract<CollabText, { readonly kind: "open" }>;

/** The page's text as shown now: each change, the reader's own or another's, draws again. */
function useTextNow(session: OpenText["session"]): string {
	return useSyncExternalStore(
		(changed) => session.follow(changed),
		() => session.text.toString(),
	);
}

/** The live page: rendered, or in the editor while `editing`. `onEdit` is there for a writer alone. */
export function MarkdownPage({
	text,
	editing,
	onEdit,
}: {
	readonly text: OpenText;
	readonly editing: boolean;
	readonly onEdit: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const markdown = useTextNow(text.session);
	if (!editing) return <Rendered markdown={markdown} onEdit={onEdit} />;
	return (
		<div className={styles.split} data-artifacts-editing="">
			<TextEditor className={styles.live} label={t("source")} language="markdown" text={text} />
			<div className={styles.preview}>
				<Rendered markdown={markdown} onEdit={undefined} />
			</div>
		</div>
	);
}

/** `markdown` rendered; a press on its words, not on a control or to select them, starts an edit. */
export function Rendered({
	markdown,
	onEdit,
}: {
	readonly markdown: string;
	readonly onEdit: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	// A run of another's typing on a long page is drawn once it settles, not at each key.
	const settled = useDeferredValue(markdown);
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
				onEdit();
			}}
		>
			<div className={styles.measure}>
				{settled.trim() === "" ? (
					<span className={styles.paneHint}>{t("emptyPage")}</span>
				) : (
					<Markdown text={settled} />
				)}
			</div>
		</div>
	);
}

/** What a press acts on by itself. */
const CONTROLS = "a, button, input, summary, select, textarea, img, svg, [role=button]";
