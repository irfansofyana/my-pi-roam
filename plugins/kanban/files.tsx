// A card's files on the page: reading them (pictures small enough shown), sending one, and the list of the files that
// came with no comment. Bytes travel over the board's own methods, in parts.

import { Heading } from "@earendil-works/elanor-react";
import { type ThingViewProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import styles from "./board.module.css";
import {
	ATTACHMENT_BYTES_MAX,
	ATTACHMENT_PART_CHARS,
	type Attachment,
	type BoardKind,
	type Card,
	type CardId,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { sizeWords } from "./rules.ts";

type Held = ThingViewProps<typeof BoardKind, readonly ["statuses", "cards"], unknown>["held"];
type WriteAccess = NonNullable<Held["can"]["write"]>;
type ReadAccess = NonNullable<Held["can"]["read"]>;
type Action = ReturnType<typeof useAction>;
const useTexts = () => useMessages(messages);
type Texts = ReturnType<typeof useTexts>["t"];

/** The largest picture shown inline: a full screen's screenshot fits; bigger ones stay a named file. */
const IMAGE_INLINE_MAX = 8 * 1024 * 1024;

/** A card's files as the page holds them: the rows, the pictures read so far (id to data address), and a new read. */
export type CardFiles = {
	readonly rows: readonly Attachment[] | undefined;
	readonly shown: ReadonlyMap<string, string>;
	readonly reload: () => Promise<void>;
};

/** Reads `card`'s files, again whenever a comment brings one. */
export function useCardFiles(card: Card, read: ReadAccess | undefined): CardFiles {
	const action = useAction();
	const [rows, setRows] = useState<readonly Attachment[] | undefined>(undefined);
	const [shown, setShown] = useState<ReadonlyMap<string, string>>(new Map());
	const reload = async () => {
		if (read === undefined) return;
		const done = await action.overlap((ctx) => read.attachments({ card: card.id }, ctx));
		if (done.kind !== "done") return;
		setRows(done.value);
		for (const image of done.value) {
			if (shown.has(image.attachment) || !image.type.startsWith("image/") || image.size > IMAGE_INLINE_MAX) continue;
			const parts: string[] = [];
			for (let part = 0; part < image.parts; part += 1) {
				const piece = await action.overlap((ctx) =>
					read.attachmentPart({ attachment: image.attachment, part }, ctx),
				);
				if (piece.kind !== "done") break;
				parts.push(piece.value);
			}
			if (parts.length !== image.parts) continue;
			const address = `data:${image.type};base64,${parts.join("")}`;
			setShown((now) => new Map(now).set(image.attachment, address));
		}
	};
	const brought = card.comments.reduce((count, comment) => count + (comment.files?.length ?? 0), 0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the list follows the card and what its comments bring.
	useEffect(() => {
		void reload();
	}, [card.id, brought]);
	return { rows, shown, reload };
}

/** Sends `file` to `card`: its id once every byte is there, or why not (a file half sent is dropped again). */
export async function sendFile(
	file: File,
	card: CardId,
	write: WriteAccess,
	action: Action,
	t: Texts,
): Promise<{ readonly id: string } | { readonly problem: string }> {
	if (file.size > ATTACHMENT_BYTES_MAX) {
		return { problem: t("attachmentTooBig", Math.round(ATTACHMENT_BYTES_MAX / (1024 * 1024))) };
	}
	const bytes = new Uint8Array(await file.arrayBuffer());
	const checksum = await checksumOf(bytes);
	const started = await action.run((ctx) =>
		write.beginAttachment(
			{
				card,
				name: (file.name || "pasted.png").slice(-200),
				type: file.type || "application/octet-stream",
				size: bytes.byteLength,
				checksum,
			},
			ctx,
		),
	);
	if (started.kind !== "done") {
		return { problem: started.kind === "failed" ? started.error : t("attachmentBusy") };
	}
	const { attachment, parts } = started.value;
	const data = base64Of(bytes);
	for (let part = 0; part < parts; part += 1) {
		const slice = data.slice(part * ATTACHMENT_PART_CHARS, (part + 1) * ATTACHMENT_PART_CHARS);
		const sent = await action.run((ctx) => write.putAttachmentPart({ attachment, part, data: slice }, ctx));
		if (sent.kind === "done") continue;
		await action.overlap((ctx) => write.dropAttachment({ attachment }, ctx));
		return { problem: sent.kind === "failed" ? sent.error : t("attachmentBusy") };
	}
	return { id: attachment };
}

/** One file: its picture when it is one, its name and size, and Remove for a writer. */
export function FileRow({
	file,
	files,
	write,
}: {
	readonly file: Attachment;
	readonly files: CardFiles;
	readonly write: WriteAccess | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const picture = files.shown.get(file.attachment);
	return (
		<li className={styles.attachment} data-kanban-attachment={file.attachment}>
			{picture === undefined ? null : <img alt={file.name} className={styles.attachmentImage} src={picture} />}
			<span className={styles.attachmentName}>{file.name}</span>
			<span className={styles.changeCounts}>{sizeWords(file.size)}</span>
			{write === undefined ? null : (
				<button
					className={styles.linkButton}
					data-kanban-attachment-drop={file.attachment}
					onClick={async () => {
						await action.run((ctx) => write.dropAttachment({ attachment: file.attachment }, ctx));
						await files.reload();
					}}
					type="button"
				>
					{t("attachmentDrop")}
				</button>
			)}
		</li>
	);
}

/** The files on the card itself, from before a comment could bring them: nothing when there are none. */
export function OwnFiles({
	card,
	files,
	write,
}: {
	readonly card: Card;
	readonly files: CardFiles;
	readonly write: WriteAccess | undefined;
}) {
	const { t } = useMessages(messages);
	const inComments = new Set(card.comments.flatMap((comment) => comment.files ?? []));
	const rows = (files.rows ?? []).filter((file) => !inComments.has(file.attachment));
	if (rows.length === 0) return null;
	return (
		<section className={styles.attachments} data-kanban-attachments="">
			<Heading level={4} size={6}>
				{t("attachmentsHeading", rows.length)}
			</Heading>
			<ul className={styles.attachmentList}>
				{rows.map((file) => (
					<FileRow file={file} files={files} key={file.attachment} write={write} />
				))}
			</ul>
		</section>
	);
}

/** Bytes as base64, for the parts the board carries. */
function base64Of(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
}

/** A file's SHA-256, hex: what tells two files with one name apart. */
async function checksumOf(bytes: Uint8Array): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
