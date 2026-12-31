// What a card changed. In its panel a short list of files that follows the work by itself (`ChangesSummary`), and over
// the board a page as wide as the pane (`ChangesPage`): the files down the start, every file's diff beside them, and
// notes written under a line, which go to the card's agent together.

import { Button, Heading, IconButton, SegmentedControl, Text } from "@earendil-works/elanor-react";
import { bool } from "@earendil-works/pi-roam/v1";
import {
	ArrowBackIcon,
	ChevronRightIcon,
	CloseIcon,
	type CodeColors,
	codeLanguage,
	ErrorLine,
	ExpandMoreIcon,
	plugin,
	RefreshIcon,
	type ThingViewProps,
	useAction,
	useCodeColors,
	useMessages,
	useNarrowViewport,
	usePageSlot,
	useWarmCodeColors,
} from "@earendil-works/pi-roam/v1/web";
import { Fragment, memo, type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import board from "./board.module.css";
import { type CardLine, StateLine } from "./card-state.tsx";
import styles from "./changes.module.css";
import type { BoardKind, Card } from "./contract.ts";
import { messages } from "./messages.ts";
import { type FilePatch, type PatchLine, readPatch, type SideRow, type Span, sideRows, spanOf } from "./patch.ts";
import { FilesWidth, Splitter, useWidth } from "./resize.tsx";

type Held = ThingViewProps<typeof BoardKind, readonly ["statuses", "cards"], unknown>["held"];
type WriteAccess = NonNullable<Held["can"]["write"]>;
type ReadAccess = NonNullable<Held["can"]["read"]>;

/** One changed file with its counts, as the board answers it. */
type ChangedFile = {
	readonly path: string;
	readonly additions: number | null;
	readonly deletions: number | null;
	readonly status: string;
};
type ChangesView = {
	readonly branch: string;
	readonly base: string;
	readonly files: readonly ChangedFile[];
	readonly patch: string;
	readonly truncated: boolean;
};

/** A card's changes on the page: `view` undefined until first read. */
export type Changes = {
	readonly view: ChangesView | undefined;
	readonly patches: ReadonlyMap<string, FilePatch>;
	readonly loading: boolean;
	readonly error: string | undefined;
	readonly reload: () => void;
};

/** A note on some lines, waiting on the page until it is sent. It stands under the last of them. */
export type Note = Span & {
	readonly id: number;
	readonly path: string;
	readonly text: string;
};

/** A note's lines, short: `3` or `3–6`. */
const linesOf = ({ from, line }: Span): string => (from === line ? `${line}` : `${from}–${line}`);

/** Whether the changes stand side by side, kept per person on this device. */
const SideBySide = plugin("kanban").pageSlot("changes-side", {
	initial: false,
	stored: { version: 1, schema: bool() },
});

/** How often a working card's changes are read again while someone looks. */
const FOLLOW_MS = 15_000;
const NO_PATCHES: ReadonlyMap<string, FilePatch> = new Map();

/**
 * The changes of `card` against `base`, undefined for none open: read when it opens or goes to another branch, when its
 * agent says something or stops, and every little while as it works, so nobody presses a button to see how far it is.
 */
export function useChanges(card: Card | undefined, base: string, read: ReadAccess | undefined): Changes {
	const action = useAction();
	const [got, setGot] = useState<{ readonly of: string; readonly view: ChangesView } | undefined>(undefined);
	const [loading, setLoading] = useState(false);
	const id = card === undefined || card.worktree === "" ? undefined : card.id;
	// Changes against another branch are no answer: read before the card was sent on, they would be landed unseen.
	const of = `${id} ${base}`;
	const latest = useRef(of);
	latest.current = of;
	const live = card !== undefined && card.session !== null && card.turnEnded === undefined && !card.archived;
	const follows = `${card?.status} ${card?.progressAt} ${card?.turnEnded?.at} ${card?.job?.step}`;
	const load = async () => {
		if (id === undefined || read === undefined) return;
		setLoading(true);
		const done = await action.overlap((ctx) => read.changes({ card: id }, ctx));
		if (latest.current !== of) return;
		setLoading(false);
		if (done.kind !== "done") return;
		// The same answer keeps its object: a read that found nothing new redraws no diff.
		setGot((now) =>
			now?.of === of && JSON.stringify(now.view) === JSON.stringify(done.value) ? now : { of, view: done.value },
		);
	};
	const reload = useRef(load);
	reload.current = load;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `follows` is what asks for another read.
	useEffect(() => {
		void reload.current();
	}, [of, read === undefined, follows]);
	useEffect(() => {
		if (id === undefined || !live) return;
		const timer = setInterval(() => {
			if (document.visibilityState === "visible") void reload.current();
		}, FOLLOW_MS);
		return () => clearInterval(timer);
	}, [id, live]);
	const view = id !== undefined && got?.of === of ? got.view : undefined;
	const patches = useMemo(() => (view === undefined ? NO_PATCHES : readPatch(view.patch)), [view]);
	return { view, patches, loading, error: action.error, reload: () => void reload.current() };
}

/** What happened to a file, as one letter. */
function letterOf(file: ChangedFile, patch: FilePatch | undefined): "A" | "D" | "R" | "M" {
	if (file.status === "??" || patch?.change === "added") return "A";
	if (patch?.change === "deleted" || file.status.includes("D")) return "D";
	return patch?.change === "renamed" ? "R" : "M";
}
const LETTER_WORDS = { A: "fileAdded", D: "fileDeleted", R: "fileRenamed", M: "fileEdited" } as const;

/** A file's letter and its name, the folder quieter; a long folder gives way before the name does. */
function FileName({ file, patch }: { readonly file: ChangedFile; readonly patch: FilePatch | undefined }) {
	const { t } = useMessages(messages);
	const letter = letterOf(file, patch);
	const cut = file.path.lastIndexOf("/") + 1;
	return (
		<>
			<span aria-label={t(LETTER_WORDS[letter])} className={styles.letter} data-letter={letter} role="img">
				{letter}
			</span>
			<span className={styles.path} title={file.path}>
				{cut === 0 ? null : <span className={styles.folder}>{file.path.slice(0, cut)}</span>}
				<span className={styles.name}>{file.path.slice(cut)}</span>
			</span>
		</>
	);
}

/** Lines added and removed; a count of none is left out. */
function Counts({ additions, deletions }: { readonly additions: number | null; readonly deletions: number | null }) {
	const { t } = useMessages(messages);
	if (additions === null) return <span className={styles.counts}>{t("changesBinary")}</span>;
	return (
		<span className={styles.counts}>
			{additions > 0 || !deletions ? <span className={styles.plus}>{`+${additions}`}</span> : null}
			{deletions ? <span className={styles.minus}>{`−${deletions}`}</span> : null}
		</span>
	);
}

const totalOf = (files: readonly ChangedFile[], side: "additions" | "deletions") =>
	files.reduce((sum, file) => sum + (file[side] ?? 0), 0);

/** How many files the panel lists before the rest is left to the page. */
const SUMMARY_FILES = 8;

/** The panel's part: which files changed and by how much. A file opens the page at its diff. */
export function ChangesSummary({
	changes,
	notes,
	onOpen,
}: {
	readonly changes: Changes;
	readonly notes: number;
	readonly onOpen: (path?: string) => void;
}) {
	const { t } = useMessages(messages);
	const [hidden, setHidden] = useState(false);
	const { view, patches, loading, error } = changes;
	const files = view?.files ?? [];
	return (
		<section className={board.changes} data-kanban-changes="">
			<div className={styles.summaryHead}>
				<Heading level={4} size={6}>
					{view === undefined ? t("changes") : t("changesHeading", files.length)}
				</Heading>
				{files.length === 0 ? null : (
					<Counts additions={totalOf(files, "additions")} deletions={totalOf(files, "deletions")} />
				)}
				<span className={styles.gap} />
				{files.length === 0 ? null : (
					<Button
						aria-expanded={!hidden}
						data-kanban-changes-hide=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => setHidden(!hidden)}
					>
						{hidden ? t("changesShow") : t("changesHide")}
					</Button>
				)}
			</div>
			{view === undefined ? (
				error === undefined ? (
					<Text className={board.meta}>{t("changesReading")}</Text>
				) : (
					<ErrorLine text={error} />
				)
			) : files.length === 0 ? (
				<Text className={board.meta}>{t("changesNoneYet")}</Text>
			) : hidden ? null : (
				<>
					<ul className={styles.files}>
						{files.slice(0, SUMMARY_FILES).map((file) => (
							<li key={file.path}>
								<button
									className={styles.file}
									data-kanban-change-file={file.path}
									onClick={() => onOpen(file.path)}
									type="button"
								>
									<FileName file={file} patch={patches.get(file.path)} />
									<Counts additions={file.additions} deletions={file.deletions} />
								</button>
							</li>
						))}
					</ul>
					<div className={board.actions}>
						<Button
							data-kanban-changes-open=""
							density="compact"
							hierarchy="secondary"
							onClick={() => onOpen()}
							pending={loading && view === undefined}
						>
							{files.length > SUMMARY_FILES ? t("changesOpenAll", files.length) : t("changesOpen")}
						</Button>
						{notes === 0 ? null : (
							<Text className={board.meta} data-kanban-notes-waiting="">
								{t("notesWaiting", notes)}
							</Text>
						)}
					</div>
				</>
			)}
		</section>
	);
}

/** The page over the board: every changed file, the notes on them, and `children` (the review) after the last. */
export function ChangesPage({
	card,
	line,
	changes,
	answerBox,
	asks,
	notes,
	onNotes,
	start,
	write,
	onClose,
	children,
}: {
	readonly card: Card;
	readonly line: CardLine | undefined;
	readonly changes: Changes;
	/** The comment box beside the review, while there is one: notes are sent from it. */
	readonly answerBox: HTMLElement | null;
	/** Whether what is sent puts the card back in work (`comesBack`). */
	readonly asks: boolean;
	readonly notes: readonly Note[];
	readonly onNotes: (notes: readonly Note[]) => void;
	/** The file to begin at. */
	readonly start: string | undefined;
	readonly write: WriteAccess | undefined;
	readonly onClose: () => void;
	readonly children?: ReactNode;
}) {
	const { t } = useMessages(messages);
	useWarmCodeColors();
	const narrow = useNarrowViewport();
	const [wantsSide, setSide] = usePageSlot(SideBySide);
	const side = wantsSide && !narrow;
	const list = useRef<HTMLElement>(null);
	const width = useWidth(FilesWidth, list);
	const page = useRef<HTMLDivElement>(null);
	const { view, patches, loading, error, reload } = changes;
	const files = view?.files ?? [];
	const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
	// The file pressed last stays marked until the person scrolls on: near the end it can't come up to the top.
	const [pressed, setPressed] = useState<string | undefined>(undefined);
	const here = pressed ?? files.find((file) => seen.has(file.path))?.path;
	const show = (path: string) => {
		setPressed(path);
		page.current?.querySelector(`[data-kanban-file="${CSS.escape(path)}"]`)?.scrollIntoView?.({ block: "start" });
	};
	const scrolled = () => setPressed(undefined);
	const ready = view !== undefined;
	const begun = useRef(false);
	// Opened at a file: once its diff is laid out, and never again as the work goes on.
	useEffect(() => {
		if (!ready || begun.current) return;
		begun.current = true;
		if (start !== undefined) show(start);
	});
	useEffect(() => page.current?.focus({ preventScroll: true }), []);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: Escape goes back to the card, as Back does.
		<div
			className={styles.page}
			data-kanban-changes-page={card.id}
			onKeyDown={(event) => {
				if (event.key !== "Escape" || event.defaultPrevented) return;
				if (event.target instanceof Element && event.target.closest("input, textarea, select") !== null) return;
				event.preventDefault();
				onClose();
			}}
			ref={page}
			tabIndex={-1}
		>
			<header className={styles.bar}>
				<IconButton aria-label={t("changesBack")} data-kanban-changes-back="" onClick={onClose}>
					<ArrowBackIcon />
				</IconButton>
				<div className={styles.barTitle}>
					<Heading className={styles.barName} level={2} size={6}>
						{`#${card.number} ${card.title}`}
					</Heading>
					{line === undefined ? null : <StateLine line={line} />}
				</div>
				{ready ? (
					<span className={styles.barTotal}>
						<span className={board.meta}>{t("changesFiles", files.length)}</span>
						<Counts additions={totalOf(files, "additions")} deletions={totalOf(files, "deletions")} />
					</span>
				) : null}
				{narrow ? null : (
					<SegmentedControl.Root
						aria-label={t("changesLayout")}
						density="compact"
						onValueChange={([next]) => {
							if (next !== undefined) setSide(next === "side");
						}}
						value={[side ? "side" : "one"]}
					>
						<SegmentedControl.Item value="one">{t("changesOne")}</SegmentedControl.Item>
						<SegmentedControl.Item data-kanban-changes-side="" value="side">
							{t("changesSide")}
						</SegmentedControl.Item>
					</SegmentedControl.Root>
				)}
				<IconButton
					aria-label={t("changesReload")}
					data-kanban-changes-reload=""
					onClick={reload}
					disabled={loading}
				>
					<RefreshIcon />
				</IconButton>
			</header>
			<ErrorLine text={error} />
			{view === undefined ? (
				error === undefined ? (
					<Text className={board.meta}>{t("changesReading")}</Text>
				) : null
			) : files.length === 0 ? (
				<Text className={board.meta}>{t("changesNoneYet")}</Text>
			) : (
				<div className={styles.body}>
					<nav aria-label={t("changesList")} className={styles.side} ref={list} style={width.style}>
						<ul className={styles.files}>
							{files.map((file) => (
								<li key={file.path}>
									<button
										aria-current={file.path === here ? "true" : undefined}
										className={styles.file}
										data-kanban-jump={file.path}
										onClick={() => show(file.path)}
										type="button"
									>
										<FileName file={file} patch={patches.get(file.path)} />
										<Counts additions={file.additions} deletions={file.deletions} />
									</button>
								</li>
							))}
						</ul>
						<Splitter edge="end" label={t("resizeFiles")} of={width} />
					</nav>
					<div className={styles.diffs} onTouchMove={scrolled} onWheel={scrolled}>
						{view.truncated ? <Text className={board.meta}>{t("changesCut")}</Text> : null}
						{files.map((file) => (
							<FileDiff
								file={file}
								key={file.path}
								notes={notes}
								onNotes={write === undefined ? undefined : onNotes}
								onSeen={setSeen}
								patch={patches.get(file.path)}
								side={side}
							/>
						))}
						{children}
					</div>
				</div>
			)}
			{write === undefined ? null : (
				<NotesBar answerBox={answerBox} asks={asks} card={card} notes={notes} onNotes={onNotes} write={write} />
			)}
		</div>
	);
}

/**
 * The notes that wait and the button that sends them, as one comment on the card; in Review, the way to the box they go
 * with.
 */
function NotesBar({
	answerBox,
	asks,
	card,
	notes,
	onNotes,
	write,
}: {
	readonly answerBox: HTMLElement | null;
	readonly asks: boolean;
	readonly card: Card;
	readonly notes: readonly Note[];
	readonly onNotes: (notes: readonly Note[]) => void;
	readonly write: WriteAccess;
}) {
	const { t } = useMessages(messages);
	const action = useAction(write);
	const [sent, setSent] = useState(false);
	// With the box on screen the bar would only cover it, and be a second way to send.
	const [boxShows, setBoxShows] = useState(false);
	useEffect(() => {
		if (answerBox === null) return;
		const shows = new IntersectionObserver((entries) => setBoxShows(entries.at(-1)?.isIntersecting ?? false));
		shows.observe(answerBox);
		return () => {
			shows.disconnect();
			setBoxShows(false);
		};
	}, [answerBox]);
	const toBox = () => {
		answerBox?.scrollIntoView({ block: "end" });
		answerBox?.querySelector<HTMLElement>("[data-kanban-comment-input]")?.focus({ preventScroll: true });
	};
	const send = async () => {
		const text = notesText(notes);
		const done = await action.run((ctx) => write.comment({ card: card.id, text }, ctx));
		if (done.kind !== "done") return;
		onNotes([]);
		setSent(true);
	};
	if (notes.length === 0) {
		return sent ? (
			<div className={styles.notesBar} data-kanban-notes-sent="">
				<Text className={board.meta}>{t("notesSent")}</Text>
			</div>
		) : null;
	}
	if (boxShows) return null;
	return (
		<div className={styles.notesBar} data-kanban-notes="">
			<Text>{t("notesWaiting", notes.length)}</Text>
			<ErrorLine text={action.error} />
			<span className={styles.gap} />
			<Button density="compact" hierarchy="tertiary" onClick={() => onNotes([])}>
				{t("notesDrop")}
			</Button>
			{answerBox === null ? (
				<Button
					data-kanban-notes-send=""
					density="compact"
					hierarchy="primary"
					onClick={() => void send()}
					pending={action.pending}
				>
					{asks ? t("requestChanges") : card.session === null ? t("notesComment") : t("notesSend")}
				</Button>
			) : (
				<Button data-kanban-notes-to-box="" density="compact" hierarchy="primary" onClick={toBox}>
					{t("notesToBox")}
				</Button>
			)}
		</div>
	);
}

/** Notes as one comment, a line each. */
export const notesText = (notes: readonly Note[]): string => notes.map(noteWords).join("\n");

/** A note as the agent reads it, naming the line in the file. */
function noteWords({ path, from, line, side, text }: Note): string {
	const many = from !== line;
	const gone = side === "old" ? ` (removed line${many ? "s" : ""})` : "";
	return `${path}:${many ? `${from}-${line}` : line}${gone} — ${text}`;
}

/** The notes that wait, in the box they are sent from: each leads to its lines, and can be dropped. */
export function NotesInBox({
	notes,
	disabled,
	onNotes,
	onOpen,
}: {
	readonly notes: readonly Note[];
	readonly disabled: boolean;
	readonly onNotes: (notes: readonly Note[]) => void;
	/** Opens the changes at a file, where they are not on the page already. */
	readonly onOpen: ((path: string) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const show = (note: Note) => {
		const drawn = document.querySelector(`[data-kanban-note-id="${note.id}"]`);
		if (onOpen === undefined) drawn?.scrollIntoView?.({ block: "center" });
		else onOpen(note.path);
	};
	return (
		<ul aria-label={t("notesList")} className={styles.boxNotes}>
			{notes.map((note) => (
				<li className={styles.boxNote} data-kanban-box-note={note.id} key={note.id}>
					<button className={styles.boxNoteOpen} onClick={() => show(note)} title={note.path} type="button">
						<span className={styles.boxNoteWhere}>
							{`${note.path.slice(note.path.lastIndexOf("/") + 1)}:${linesOf(note)}`}
						</span>
						<span className={styles.boxNoteText}>{note.text}</span>
					</button>
					<IconButton
						aria-label={t("noteDrop", linesOf(note))}
						density="compact"
						disabled={disabled}
						onClick={() => onNotes(notes.filter((each) => each.id !== note.id))}
					>
						<CloseIcon />
					</IconButton>
				</li>
			))}
		</ul>
	);
}

/** A diff longer than this starts folded, as does a lockfile: nobody came for it, and it hides what they came for. */
const LONG = 1_000;
const LOCKFILE = /(^|\/)(package-lock\.json|[^/]*\.lock|pnpm-lock\.yaml|bun\.lockb?|go\.sum)$/;

const changedLines = (patch: FilePatch) =>
	patch.lines.filter((each) => each.kind === "add" || each.kind === "del").length;

const FileDiff = memo(function FileDiff({
	file,
	patch,
	side,
	notes,
	onNotes,
	onSeen,
}: {
	readonly file: ChangedFile;
	readonly patch: FilePatch | undefined;
	readonly side: boolean;
	readonly notes: readonly Note[];
	readonly onNotes: ((notes: readonly Note[]) => void) | undefined;
	readonly onSeen: (change: (seen: ReadonlySet<string>) => ReadonlySet<string>) => void;
}) {
	const { t } = useMessages(messages);
	const { path } = file;
	const [open, setOpen] = useState(() => (patch?.lines.length ?? 0) <= LONG && !LOCKFILE.test(path));
	const root = useRef<HTMLElement>(null);
	// Colored once it was on screen, and left so.
	const [visited, setVisited] = useState(false);
	useEffect(() => {
		const element = root.current;
		if (element === null) return;
		const visit = new IntersectionObserver((entries) => {
			if (entries.some((entry) => entry.isIntersecting)) setVisited(true);
		});
		// Being read: under the page's bar, in the upper part of the window.
		const reading = new IntersectionObserver(
			(entries) => {
				const on = entries.at(-1)?.isIntersecting ?? false;
				onSeen((seen) => {
					if (seen.has(path) === on) return seen;
					const next = new Set(seen);
					if (on) next.add(path);
					else next.delete(path);
					return next;
				});
			},
			{ rootMargin: "-160px 0px -50% 0px" },
		);
		visit.observe(element);
		reading.observe(element);
		return () => {
			visit.disconnect();
			reading.disconnect();
		};
	}, [path, onSeen]);
	const missing = patch === undefined ? 0 : (file.additions ?? 0) + (file.deletions ?? 0) - changedLines(patch);
	return (
		<section className={styles.diff} data-kanban-file={path} ref={root}>
			<h3 className={styles.diffHead}>
				<button aria-expanded={open} className={styles.fold} onClick={() => setOpen(!open)} type="button">
					{open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
					<FileName file={file} patch={patch} />
					<Counts additions={file.additions} deletions={file.deletions} />
				</button>
			</h3>
			{!open ? null : (
				<>
					{patch?.from === undefined ? null : <p className={styles.said}>{t("fileRenamedFrom", patch.from)}</p>}
					{patch === undefined || patch.lines.length === 0 ? (
						<p className={styles.said}>
							{file.additions === null
								? t("changesBinaryFile")
								: file.additions + (file.deletions ?? 0) === 0
									? t("changesNone")
									: t("changesTooLong")}
						</p>
					) : (
						<Lines
							colored={visited}
							lines={patch.lines}
							notes={notes}
							onNotes={onNotes}
							path={path}
							side={side}
						/>
					)}
					{missing > 0 ? <p className={styles.said}>{t("changesMore", missing)}</p> : null}
				</>
			)}
		</section>
	);
});

/** The lines a note is being written on; `id` when it is one written before. */
type Asked = Span & { readonly id?: number };

/** Indexes of a file's lines, the first and the last taken. */
type Taken = { readonly a: number; readonly b: number };

/** The lines of `root` whose words are selected; undefined while none are, or some are outside it. */
function selectedLines(root: HTMLElement): Taken | undefined {
	const selection = document.getSelection();
	if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return undefined;
	const range = selection.getRangeAt(0);
	if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return undefined;
	const taken = [...root.querySelectorAll<HTMLElement>("[data-at]")].filter((words) => {
		if (!range.intersectsNode(words) || getComputedStyle(words).userSelect === "none") return false;
		// A selection that only touches a line's end or start has none of it; an empty line within has nothing to have.
		const part = document.createRange();
		part.selectNodeContents(words);
		const whole = part.toString();
		if (words.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
		if (words.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
		return whole === "" || part.toString() !== "";
	});
	const at = taken.map((words) => Number(words.dataset.at));
	return at.length === 0 ? undefined : { a: Math.min(...at), b: Math.max(...at) };
}

/** The lines of `root` a person has selected, once they let go; `clear` forgets them. */
function useSelectedLines(root: RefObject<HTMLElement | null>, on: boolean) {
	const [taken, setTaken] = useState<Taken | undefined>(undefined);
	useEffect(() => {
		if (!on) return;
		let pressed = false;
		const read = () => {
			if (pressed || root.current === null) return;
			const next = selectedLines(root.current);
			setTaken((now) => (now?.a === next?.a && now?.b === next?.b ? now : next));
		};
		const down = (event: PointerEvent) => {
			pressed = event.pointerType === "mouse";
		};
		const up = () => {
			pressed = false;
			// The browser drops a selection that was clicked away only after this event.
			setTimeout(read);
		};
		document.addEventListener("selectionchange", read);
		document.addEventListener("pointerdown", down);
		document.addEventListener("pointerup", up);
		document.addEventListener("pointercancel", up);
		return () => {
			document.removeEventListener("selectionchange", read);
			document.removeEventListener("pointerdown", down);
			document.removeEventListener("pointerup", up);
			document.removeEventListener("pointercancel", up);
		};
	}, [root, on]);
	return taken;
}

function Lines({
	path,
	lines,
	side,
	colored,
	notes,
	onNotes,
}: {
	readonly path: string;
	readonly lines: readonly PatchLine[];
	readonly side: boolean;
	readonly colored: boolean;
	readonly notes: readonly Note[];
	readonly onNotes: ((notes: readonly Note[]) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const [asking, setAsking] = useState<Asked | undefined>(undefined);
	const root = useRef<HTMLDivElement>(null);
	const selected = useSelectedLines(root, onNotes !== undefined);
	// Line numbers dragged over: from the one pressed to the one the pointer is at.
	const [dragged, setDragged] = useState<(Taken & { readonly on: "old" | "new" }) | undefined>(undefined);
	const dragging = dragged !== undefined;
	// Kept beside the state: the button may be let go before the last line is drawn.
	const latest = useRef(dragged);
	const drag = (next: typeof dragged) => {
		latest.current = next;
		setDragged(next);
	};
	useEffect(() => {
		if (!dragging) return;
		const end = () => {
			const over = latest.current;
			latest.current = undefined;
			setDragged(undefined);
			const span = over === undefined || over.a === over.b ? undefined : spanOf(lines, over.a, over.b);
			if (span !== undefined) setAsking(span);
		};
		document.addEventListener("pointerup", end);
		document.addEventListener("pointercancel", end);
		return () => {
			document.removeEventListener("pointerup", end);
			document.removeEventListener("pointercancel", end);
		};
	}, [dragging, lines]);
	const own = notes.filter((note) => note.path === path);
	/** Whether line `index` is one a note is on, or is about to be. */
	const marked = (index: number | undefined): "" | undefined => {
		if (index === undefined) return undefined;
		if (dragged !== undefined) {
			return index >= Math.min(dragged.a, dragged.b) && index <= Math.max(dragged.a, dragged.b) ? "" : undefined;
		}
		const { kind, old, new: now } = lines[index]!;
		const at = kind === "del" ? old : now;
		const side = kind === "del" ? "old" : "new";
		return at !== undefined &&
			kind !== "hunk" &&
			[...own, ...(asking === undefined ? [] : [asking])].some(
				(span) => span.side === side && span.from <= at && at <= span.line,
			)
			? ""
			: undefined;
	};
	/** After the last selected line: the button that writes a note on them all. */
	const offer = (index: number | undefined) => {
		if (selected === undefined || index !== selected.b || asking !== undefined) return null;
		const span = spanOf(lines, selected.a, selected.b);
		if (span === undefined) return null;
		return (
			<span className={styles.offer}>
				<Button
					data-kanban-note-selected=""
					density="compact"
					hierarchy="primary"
					onClick={() => {
						document.getSelection()?.removeAllRanges();
						setAsking(span);
					}}
					// Pressing it would drop the selection it is about.
					onMouseDown={(event) => event.preventDefault()}
				>
					{t("noteSelected", linesOf(span), span.from !== span.line)}
				</Button>
			</span>
		);
	};
	const words = useWords(lines, colored ? codeLanguage(path.slice(path.lastIndexOf("/") + 1)) : undefined);
	const rows = useMemo<readonly SideRow[]>(
		() => (side ? sideRows(lines) : lines.map((_line, index) => ({ left: index, right: index }))),
		[lines, side],
	);
	/** Line `index`'s number on `on`, which adds a note when pressed. */
	const number = (index: number, on: "old" | "new") => {
		const at = lines[index]![on];
		const kind = lines[index]!.kind;
		// A line that stayed is noted where it stands now.
		if (at === undefined || onNotes === undefined || (on === "old" && kind !== "del")) {
			return <span className={styles.number}>{at}</span>;
		}
		return (
			<button
				aria-label={t("noteLine", at)}
				className={styles.number}
				data-kanban-note-line={`${on}:${at}`}
				onClick={() => setAsking({ side: on, from: at, line: at })}
				// A drag over the numbers takes their lines, not the words beside them.
				onMouseDown={(event) => event.preventDefault()}
				onPointerDown={(event) => {
					if (event.pointerType === "mouse" && event.button === 0) drag({ a: index, b: index, on });
				}}
				// Not `onPointerEnter`: React makes that of the leaving of the line before, which Chrome does not tell once its
				// + has come up under the pointer.
				onPointerOver={() => {
					if (latest.current?.on === on) drag({ ...latest.current, b: index });
				}}
				type="button"
			>
				{at}
			</button>
		);
	};
	const under = (index: number | undefined): ReactNode => {
		const line = index === undefined ? undefined : lines[index]!;
		if (line === undefined || line.kind === "hunk") return null;
		const on = line.kind === "del" ? "old" : "new";
		const at = line[on]!;
		const here = own.filter((note) => note.side === on && note.line === at);
		const asked = asking !== undefined && asking.side === on && asking.line === at ? asking : undefined;
		if (here.length === 0 && asked === undefined) return null;
		const form = (span: Asked, text?: string) => (
			<NoteForm
				key={span.id ?? "new"}
				onCancel={() => setAsking(undefined)}
				onSave={(said) => {
					const { side, from, line: last } = span;
					const id = span.id ?? Math.max(0, ...notes.map((note) => note.id)) + 1;
					const note: Note = { id, path, side, from, line: last, text: said };
					onNotes?.(
						span.id === undefined ? [...notes, note] : notes.map((each) => (each.id === id ? note : each)),
					);
					setAsking(undefined);
				}}
				on={t("noteOn", linesOf(span), span.from !== span.line)}
				text={text}
			/>
		);
		return (
			<div className={styles.under}>
				{here.map((note) =>
					asked?.id === note.id ? (
						form(asked, note.text)
					) : (
						<div
							className={styles.note}
							data-kanban-note={`${path}:${linesOf(note)}`}
							data-kanban-note-id={note.id}
							key={note.id}
						>
							<span className={styles.noteOn}>{t("noteOn", linesOf(note), note.from !== note.line)}</span>
							<span>{note.text}</span>
							{onNotes === undefined ? null : (
								<span className={styles.noteTools}>
									<button
										className={board.linkButton}
										data-kanban-note-edit=""
										onClick={() => setAsking(note)}
										type="button"
									>
										{t("edit")}
									</button>
									<button
										className={board.linkButton}
										onClick={() => onNotes(notes.filter((each) => each.id !== note.id))}
										type="button"
									>
										{t("noteRemove")}
									</button>
								</span>
							)}
						</div>
					),
				)}
				{asked === undefined || asked.id !== undefined ? null : form(asked)}
			</div>
		);
	};
	const code = (index: number | undefined, sign: boolean) => {
		if (index === undefined) return null;
		const { kind } = lines[index]!;
		return (
			<span className={styles.code} data-kind={kind}>
				{sign ? <span className={styles.sign}>{kind === "add" ? "+" : kind === "del" ? "-" : " "}</span> : null}
				<span className={styles.text} data-at={index}>
					{words(index)}
				</span>
			</span>
		);
	};
	const kindOf = (index: number | undefined) => (index === undefined ? "none" : lines[index]!.kind);
	return (
		<div
			className={styles.lines}
			data-side={side ? "" : undefined}
			// Side by side, a selection keeps to the side it began on. Set on the page itself: drawn, it would come too late.
			onPointerDown={(event) => {
				const from = event.target instanceof Element ? event.target.closest("[data-half]") : null;
				event.currentTarget.dataset.selects = from?.getAttribute("data-half") ?? "";
			}}
			ref={root}
			{...(side ? { "data-kanban-patch-side": "" } : { "data-kanban-patch": "" })}
		>
			{rows.map(({ left, right }, at) => {
				const hunk = kindOf(left) === "hunk" ? lines[left!] : undefined;
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: a diff's rows are positional.
					<Fragment key={at}>
						{hunk !== undefined ? (
							// A diff that begins with the file says nothing by saying so.
							at === 0 && (hunk.new ?? 0) <= 1 ? null : (
								<div className={styles.hunk}>{t("changesFrom", hunk.new ?? 0, hunk.text)}</div>
							)
						) : side ? (
							<div className={styles.pair}>
								<div className={styles.row} data-half="old" data-kind={kindOf(left)} data-marked={marked(left)}>
									{left === undefined ? <span className={styles.number} /> : number(left, "old")}
									{code(left, true)}
									{left === right ? null : offer(left)}
								</div>
								<div
									className={styles.row}
									data-half="new"
									data-kind={kindOf(right)}
									data-marked={marked(right)}
								>
									{right === undefined ? <span className={styles.number} /> : number(right, "new")}
									{code(right, true)}
									{offer(right)}
								</div>
							</div>
						) : (
							<div className={styles.row} data-kind={kindOf(left)} data-marked={marked(left)}>
								{number(left!, "old")}
								{number(left!, "new")}
								{code(left, true)}
								{offer(left)}
							</div>
						)}
						{side && left !== right ? under(left) : null}
						{under(right)}
					</Fragment>
				);
			})}
		</div>
	);
}

/**
 * Each line's words in the file's colors. The two sides are colored apart, so a string or a comment one of them opens
 * never colors the other's lines.
 */
function useWords(lines: readonly PatchLine[], language: string | undefined): (index: number) => ReactNode {
	const sides = useMemo(() => {
		const old: string[] = [];
		const now: string[] = [];
		const at = lines.map(({ kind, text }) => {
			if (kind === "hunk") return undefined;
			if (kind !== "add") old.push(text);
			if (kind !== "del") now.push(text);
			return kind === "del" ? { old: old.length - 1 } : { now: now.length - 1 };
		});
		return { old: old.join("\n"), now: now.join("\n"), at, all: { from: 0, to: lines.length } };
	}, [lines]);
	const old = useCodeColors(sides.old, language, sides.all);
	const now = useCodeColors(sides.now, language, sides.all);
	const drawn = (colors: CodeColors, line: number, text: string): ReactNode => {
		const tokens = colors.lines[line - colors.from];
		if (tokens === undefined) return text;
		return tokens.map((token, index) => (
			// biome-ignore lint/suspicious/noArrayIndexKey: a line's tokens are positional.
			<span key={index} style={{ color: token.color }}>
				{token.content}
			</span>
		));
	};
	return (index) => {
		const { text } = lines[index]!;
		const at = sides.at[index];
		if (at === undefined) return text;
		return at.old === undefined ? drawn(now, at.now, text) : drawn(old, at.old, text);
	};
}

/**
 * Where a note is written, under its line. Enter keeps it, Shift+Enter starts a line. Escape leaves an untouched one;
 * with something written it says how to leave instead, so a slip loses no words.
 */
function NoteForm({
	on,
	text: before = "",
	onSave,
	onCancel,
}: {
	/** Which lines it is on, in words. */
	readonly on: string;
	readonly text?: string | undefined;
	readonly onSave: (text: string) => void;
	readonly onCancel: () => void;
}) {
	const { t } = useMessages(messages);
	const [text, setText] = useState(before);
	const [stayed, setStayed] = useState(false);
	const save = () => {
		if (text.trim() !== "") onSave(text.trim());
	};
	return (
		<form
			className={styles.noteForm}
			data-kanban-note-form=""
			onSubmit={(event) => {
				event.preventDefault();
				save();
			}}
		>
			<span className={styles.noteOn}>{on}</span>
			<textarea
				aria-label={t("noteText")}
				// biome-ignore lint/a11y/noAutofocus: the person just asked to write here.
				autoFocus
				className={board.captureField}
				onChange={(event) => setText(event.target.value)}
				onKeyDown={(event) => {
					// While an input method composes, Escape and Enter are its own.
					if (event.nativeEvent.isComposing) return;
					if (event.key === "Escape") {
						event.preventDefault();
						if (text.trim() === before.trim() || text.trim() === "") onCancel();
						else setStayed(true);
					} else if (event.key === "Enter" && !event.shiftKey) {
						event.preventDefault();
						save();
					}
				}}
				placeholder={t("noteHint")}
				rows={2}
				value={text}
			/>
			{stayed ? (
				<Text className={board.hint} data-kanban-note-stayed="" role="status">
					{t("noteStayed")}
				</Text>
			) : null}
			<div className={board.actions}>
				<Button data-kanban-note-save="" density="compact" hierarchy="secondary" type="submit">
					{t("noteSave")}
				</Button>
				<Button density="compact" hierarchy="tertiary" onClick={onCancel} type="button">
					{t("cancel")}
				</Button>
			</div>
		</form>
	);
}
