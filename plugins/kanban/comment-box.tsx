// Where a person writes a comment: the design system's composer, as in a session's chat. Files are picked with +, pasted
// or dropped; they wait above the words and go with the comment. Pi Roam's own composer is not used: it uploads into a
// session only, and a card may have none.

import { Button, Composer, Text } from "@earendil-works/elanor-react";
import { CloseIcon, ErrorLine, type ThingViewProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import styles from "./board.module.css";
import { type Note, NotesInBox, notesText } from "./changes.tsx";
import { type BoardKind, type Card, COMMENT_FILES_MAX } from "./contract.ts";
import { sendFile } from "./files.tsx";
import { messages } from "./messages.ts";

type Held = ThingViewProps<typeof BoardKind, readonly ["statuses", "cards"], unknown>["held"];
type WriteAccess = NonNullable<Held["can"]["write"]>;

/** A file waiting to go with the comment; `picture` is its address on this page when it is an image. */
type Waiting = { readonly id: number; readonly file: File; readonly picture: string | undefined };

const wordsOf = (value: readonly (string | { readonly label: string })[]): string =>
	value.map((part) => (typeof part === "string" ? part : part.label)).join("");

/** Where Enter writes a line, as in the chat: a device worked by touch, which sends with the button. */
const onTouch = (): boolean => window.matchMedia?.("(pointer: coarse)").matches ?? false;

/**
 * The comment box of `card`; its `text` is held by the board, the same in the panel and beside the changes. Notes on
 * lines that wait go with what is sent. Where that puts the card back in work (`asks`), the button says so.
 */
export function CommentBox({
	card,
	text,
	onText,
	write,
	asks,
	notes,
	onNotes,
	onOpenNote,
	onDrafting,
}: {
	/** The column the card goes back to when this is sent; undefined where it stays. */
	readonly asks: string | undefined;
	readonly notes: readonly Note[];
	readonly onNotes: (notes: readonly Note[]) => void;
	/** Opens the changes at a note's file; undefined beside the changes themselves. */
	readonly onOpenNote?: (path: string) => void;
	/** Told whether something waits here to be sent. */
	readonly onDrafting?: (drafting: boolean) => void;
	readonly card: Card;
	readonly text: string;
	readonly onText: (text: string) => void;
	readonly write: WriteAccess;
}) {
	const { t } = useMessages(messages);
	const action = useAction(write);
	const [waiting, setWaiting] = useState<readonly Waiting[]>([]);
	const [sending, setSending] = useState(false);
	const [problem, setProblem] = useState<string | undefined>(undefined);
	const nextId = useRef(0);
	const pictures = useRef(new Set<string>());
	useEffect(() => {
		const made = pictures.current;
		return () => {
			for (const address of made) URL.revokeObjectURL(address);
		};
	}, []);

	const drafting = text.trim() !== "" || waiting.length > 0 || sending;
	useEffect(() => onDrafting?.(drafting), [onDrafting, drafting]);

	const add = (files: readonly File[]) => {
		const room = COMMENT_FILES_MAX - waiting.length;
		setProblem(files.length > room ? t("commentFilesMax", COMMENT_FILES_MAX) : undefined);
		const added = files.slice(0, room).map((file): Waiting => {
			nextId.current += 1;
			const picture = file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined;
			if (picture !== undefined) pictures.current.add(picture);
			return { id: nextId.current, file, picture };
		});
		setWaiting((now) => [...now, ...added]);
	};

	// A screenshot pasted anywhere in the open card joins the comment; the box takes its own pastes, and a text field
	// (the title being edited, a note) keeps what is pasted into it.
	const latest = useRef(add);
	latest.current = add;
	useEffect(() => {
		const onPaste = (event: ClipboardEvent) => {
			const target = event.target;
			if (!(target instanceof Element) || target.closest(`[data-kanban-card-panel="${card.id}"]`) === null) return;
			if (target.closest("[data-kanban-composer], input, textarea") !== null) return;
			const picked = [...(event.clipboardData?.files ?? [])];
			if (picked.length === 0) return;
			event.preventDefault();
			latest.current(picked);
		};
		document.addEventListener("paste", onPaste);
		return () => document.removeEventListener("paste", onPaste);
	}, [card.id]);

	const send = async () => {
		if (sending) return;
		const words = [text.trim(), notesText(notes)].filter((each) => each !== "").join("\n\n");
		if (words === "" && waiting.length === 0) {
			setProblem(t("errorComment"));
			return;
		}
		setSending(true);
		setProblem(undefined);
		const files: string[] = [];
		try {
			let why: string | undefined;
			for (const { file } of waiting) {
				const sent = await sendFile(file, card.id, write, action, t);
				if ("problem" in sent) {
					why = sent.problem;
					break;
				}
				files.push(sent.id);
			}
			if (why === undefined) {
				const done = await action.run((ctx) =>
					write.comment({ card: card.id, text: words, ...(files.length === 0 ? {} : { files }) }, ctx),
				);
				if (done.kind === "done") {
					onText("");
					setWaiting([]);
					if (notes.length > 0) onNotes([]);
					// It is on the card either way; one that stayed where it was did not reach its agent.
					if (asks !== undefined && done.value.status === card.status) setProblem(t("changesNotTold"));
					return;
				}
				why = done.kind === "failed" ? done.error : t("attachmentBusy");
			}
			// Nothing was said: what went up for it is taken back, and the words and files stay here to send again.
			for (const attachment of files) await action.overlap((ctx) => write.dropAttachment({ attachment }, ctx));
			setProblem(why);
		} finally {
			setSending(false);
		}
	};

	return (
		<div className={styles.commentForm} data-kanban-composer="">
			<Composer.Root
				disabled={sending}
				onAttach={(files) => add(files)}
				onSubmit={() => void send()}
				onValueChange={(value) => onText(wordsOf(value))}
				submitShortcut={onTouch() ? "mod-enter" : "enter"}
				toText={wordsOf}
				value={text === "" ? [] : [text]}
			>
				<Composer.Panel className={styles.commentPanel}>
					<Composer.InputGroup>
						{notes.length === 0 ? null : (
							<NotesInBox disabled={sending} notes={notes} onNotes={onNotes} onOpen={onOpenNote} />
						)}
						{waiting.length === 0 ? null : (
							<ul className={styles.waitingFiles}>
								{waiting.map(({ id, file, picture }) => (
									<li className={styles.waitingFile} data-kanban-waiting-file="" key={id}>
										{picture === undefined ? (
											<span className={styles.waitingName}>{file.name}</span>
										) : (
											<img alt={file.name} src={picture} />
										)}
										<button
											aria-label={t("commentFileRemove", file.name)}
											className={styles.waitingRemove}
											disabled={sending}
											onClick={() => setWaiting((now) => now.filter((each) => each.id !== id))}
											type="button"
										>
											<CloseIcon />
										</button>
									</li>
								))}
							</ul>
						)}
						<Composer.Prompt
							aria-label={t("comment")}
							data-kanban-comment-input=""
							maxRows={10}
							placeholder={
								notes.length > 0
									? t("notesMore")
									: asks !== undefined
										? t("writeChanges")
										: card.session === null
											? t("commentPlaceholder")
											: t("commentToAgent")
							}
						/>
						<Composer.Controls className={styles.commentControls}>
							<Composer.Attach aria-label={t("commentAttach")} data-kanban-comment-attach="" multiple />
							{sending && waiting.length > 0 ? (
								<span className={styles.meta}>{t("attachmentSending")}</span>
							) : null}
							{asks === undefined ? (
								<Composer.Submit aria-label={t("sendComment")} data-kanban-comment-submit="" />
							) : (
								<Button
									data-kanban-comment-submit=""
									density="compact"
									hierarchy="secondary"
									onClick={() => void send()}
									pending={sending}
									type="button"
								>
									{t("requestChanges")}
								</Button>
							)}
						</Composer.Controls>
					</Composer.InputGroup>
				</Composer.Panel>
			</Composer.Root>
			{asks === undefined ? null : (
				<Text className={styles.meta} data-kanban-comment-hint="">
					{t("asksBack", asks)}
				</Text>
			)}
			<ErrorLine text={problem} />
		</div>
	);
}
