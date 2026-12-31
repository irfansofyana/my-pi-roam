// The Kanban plugin's page: a board's columns of cards, a new-card form, and the open card beside them. The page
// writes through the board's `write` tick only; a viewer gets the columns and cards with no controls that change
// them.

import { Button, ButtonLink, Heading, IconButton, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	CloseIcon,
	ErrorLine,
	type RouteShape,
	SettingsIcon,
	SheetFrame,
	type ThingViewProps,
	useAction,
	useLinks,
	useMessages,
	usePageSlot,
	useSheet,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { type DragEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { BaseField } from "./base-field.tsx";
import styles from "./board.module.css";
import { BoardSwitch } from "./board-switch.tsx";
import { agoOf, lineOf, requestOf, StateLine } from "./card-state.tsx";
import { type Changes, ChangesPage, ChangesSummary, type Note, useChanges } from "./changes.tsx";
import { CommentBox } from "./comment-box.tsx";
import {
	type Author,
	type BoardId,
	BoardKind,
	type Card,
	type CardChange,
	type NewCard,
	type Status,
} from "./contract.ts";
import { CaptureSlot, NewCardSlot, type NewDraft, useCardWords } from "./drafts.ts";
import { FileRow, OwnFiles, useCardFiles } from "./files.tsx";
import { LandingField, useLandingChoice } from "./land-choice.tsx";
import { IN_CODING } from "./links.ts";
import { messages } from "./messages.ts";
import { LastBoard } from "./places.ts";
import { PanelWidth, Splitter, useWidth } from "./resize.tsx";
import { ReviewAnswer, useReviews } from "./review.tsx";
import { cardNumbers, comesBack, hasStopped, isIdle, stageOf, stewardNeeds, unfinishedBlockers } from "./rules.ts";
import { BoardSettingsSheet, settingsSheet } from "./settings.tsx";
import { useNow } from "./use-now.ts";

/** What the board view reads: its columns and cards, in the hold's first answer. */
export const BOARD_READ = ["statuses", "cards"] as const;

/** The board view's piece of the address: no card, one card's panel open, or that card's changes over the board. */
export type BoardMode = { readonly card: string | null; readonly changes?: true };

/** Parses `card/<id>` and `card/<id>/changes` in the board's address; no segments means no card open. */
export const BoardRoute: RouteShape<BoardMode> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: { card: null }, inner: [] };
		if (segments.length === 2 && segments[0] === "card" && segments[1] !== "") {
			return { value: { card: segments[1]! }, inner: [] };
		}
		if (segments.length === 3 && segments[0] === "card" && segments[1] !== "" && segments[2] === "changes") {
			return { value: { card: segments[1]!, changes: true }, inner: [] };
		}
		return undefined;
	},
	format: (mode) =>
		mode.card === null ? [] : mode.changes === true ? ["card", mode.card, "changes"] : ["card", mode.card],
};

type BoardScreenProps = ThingViewProps<typeof BoardKind, typeof BOARD_READ, BoardMode>;
type BoardHeld = BoardScreenProps["held"];
type WriteAccess = NonNullable<BoardHeld["can"]["write"]>;
type ReadAccess = NonNullable<BoardHeld["can"]["read"]>;
type CardDraft = {
	readonly title: string;
	readonly description: string;
	readonly labels: string;
	readonly blockedBy: string;
	readonly base: string;
};

/** The new-card sheet's id among the page's sheets. */
const NEW_CARD = "kanban-new-card";

/** The board's columns, cards and open-card panel. */
export function BoardScreen({ held, route, thing, workspace }: BoardScreenProps) {
	const { t } = useMessages(messages);
	const { statuses, cards } = held.data;
	const write = held.can.write;
	const read = held.can.read;
	const sheet = useSheet();
	const action = useAction(write);
	const boards = useThings(workspace, { kind: BoardKind });
	const name = boards.kind === "ready" ? boards.rows.find((row) => row.thing === thing)?.name : undefined;
	// The board "Kanban" opens again from outside any project.
	const [, setLast] = usePageSlot(LastBoard);
	useEffect(() => setLast({ workspace, board: thing }), [setLast, workspace, thing]);
	const [showArchived, setShowArchived] = useState(false);
	const [filter, setFilter] = useState("");
	const [adding, setAdding] = useState(false);
	const [dragged, setDragged] = useState<string | undefined>(undefined);
	const [over, setOver] = useState<string | undefined>(undefined);
	const [refusal, setRefusal] = useState<string | undefined>(undefined);
	const selected = route.value.card ?? undefined;
	const selectedCard = selected === undefined ? undefined : cards.find((card) => card.id === selected);
	// Beside the board's own data: a viewer sees the board and not its settings.
	const settings = useThing(BoardKind, workspace, thing, ["config"]);
	const boardBase = settings.kind === "ready" ? settings.held.data.config.base : "";
	const changes = useChanges(selectedCard, selectedCard?.base ?? boardBase, read);
	const openId = selectedCard?.id;
	// What is being written on the open card, the same in its panel and beside its changes.
	const words = useCardWords(thing, openId);
	useEffect(() => {
		// The columns narrow as the card opens: its tile stays in sight beside it.
		if (openId === undefined) return;
		const tile = document.querySelector(`[data-kanban-card="${CSS.escape(openId)}"]`);
		tile?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
	}, [openId]);
	const [answerBox, setAnswerBox] = useState<HTMLElement | null>(null);
	const [startAt, setStartAt] = useState<string | undefined>(undefined);
	const reading = selectedCard !== undefined && route.value.changes === true && read !== undefined;
	const active = cards.filter((card) => !card.archived);
	const visible = (showArchived ? cards : active).filter((card) => matches(card, filter));
	const backlog = statuses.find((status) => status.stage === "backlog")?.id;
	// The clock ticks, so a card that goes quiet redraws without any data change.
	const now = useNow();
	// What needs a person, computed and never stored: a failure, an agent that stopped or went silent, a card to land.
	const needs = stewardNeeds(cards, statuses, now);
	const groups = [
		{ key: "failed", tone: "negative", label: t("todoFailed", needs.failed.length), list: needs.failed },
		{ key: "stopped", tone: "warning", label: t("todoStopped", needs.stopped.length), list: needs.stopped },
		{ key: "quiet", tone: "warning", label: t("todoQuiet", needs.quiet.length), list: needs.quiet },
		{ key: "review", tone: "warning", label: t("todoReview", needs.review.length), list: needs.review },
	].filter((group) => group.list.length > 0);

	/** Moves the card dropped on column `status`; what the board refuses is said above the columns. */
	const drop = async (status: Status) => {
		const card = cards.find((each) => each.id === dragged);
		setDragged(undefined);
		setOver(undefined);
		if (write === undefined || card === undefined || card.status === status.id) return;
		setRefusal(undefined);
		// Done by hand does not land anything: a slip of the mouse must not make unlanded work look finished.
		if (status.stage === "done" && card.worktree !== "") {
			setRefusal(t("dropUnlanded", card.number));
			return;
		}
		await action.run((ctx) => write.move({ card: card.id, status: status.id }, ctx));
	};
	const start = async (card: Card) => {
		if (write === undefined) return;
		setRefusal(undefined);
		await action.run((ctx) => write.start({ card: card.id }, ctx));
	};
	/** Escape closes the open card, unless a field has it. */
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key !== "Escape" || event.defaultPrevented || selectedCard === undefined) return;
		if (event.target instanceof Element && event.target.closest("input, textarea, select") !== null) return;
		event.preventDefault();
		route.go({ card: null });
	};
	const page = reading ? (
		<div className={styles.board}>
			<ChangesPage
				card={selectedCard}
				changes={changes}
				answerBox={answerBox}
				asks={asksOf(selectedCard, statuses) !== undefined}
				key={selectedCard.id}
				line={lineOf(selectedCard, cards, statuses, now, t)}
				notes={words.notes}
				onClose={() => route.go({ card: selectedCard.id })}
				onNotes={words.setNotes}
				start={startAt}
				write={write}
			>
				<OpenReview
					boxRef={setAnswerBox}
					card={selectedCard}
					notes={words.notes}
					onNotes={words.setNotes}
					onText={words.setComment}
					read={read}
					statuses={statuses}
					text={words.comment}
					write={write}
				/>
			</ChangesPage>
		</div>
	) : null;
	// Behind the changes the board stays as it was: its scroll, a comment half written, the files that wait with it.
	const behind = (
		<div className={styles.board} data-kanban-board="" hidden={reading}>
			<header className={styles.head}>
				<div className={styles.headTitle}>
					<Heading level={2} size={4}>
						<BoardSwitch board={thing} name={name ?? t("kindTitle")} />
					</Heading>
					<Text className={styles.meta} data-kanban-summary="">
						{t("boardSummary", active.length, statuses.length)}
					</Text>
				</div>
				<div className={styles.headTools}>
					{cards.length === 0 ? null : (
						<input
							aria-label={t("filter")}
							className={styles.filter}
							data-kanban-filter=""
							onChange={(event) => setFilter(event.target.value)}
							placeholder={t("filter")}
							type="search"
							value={filter}
						/>
					)}
					{cards.some((card) => card.archived) ? (
						<label className={styles.toggle}>
							<input
								checked={showArchived}
								data-kanban-show-archived=""
								onChange={(event) => setShowArchived(event.target.checked)}
								type="checkbox"
							/>
							<span>{t("showArchived")}</span>
						</label>
					) : null}
					{write === undefined ? null : (
						<Button
							data-kanban-new=""
							density="compact"
							hierarchy="primary"
							iconStart={<AddIcon />}
							onClick={() => sheet.open(NEW_CARD)}
						>
							{t("newCard")}
						</Button>
					)}
					{held.can.settings === undefined ? null : (
						<IconButton
							aria-label={t("boardSettings")}
							data-kanban-board-settings=""
							density="compact"
							hierarchy="tertiary"
							onClick={() => sheet.open(settingsSheet(thing))}
							title={t("boardSettings")}
						>
							<SettingsIcon />
						</IconButton>
					)}
				</div>
			</header>
			{sheet.isOpen(settingsSheet(thing)) ? (
				<BoardSettingsSheet
					board={thing}
					name={name ?? t("kindTitle")}
					onClose={sheet.close}
					workspace={workspace}
				/>
			) : null}
			{groups.length === 0 ? null : (
				<section aria-label={t("needsYou")} className={styles.todo} data-kanban-todo="">
					{groups.map((group) => (
						<div className={styles.todoGroup} data-kanban-todo-group={group.key} key={group.key}>
							<span className={styles.todoLabel} data-tone={group.tone}>
								{group.label}
							</span>
							{group.list.map((card) => (
								<button
									className={styles.todoChip}
									data-kanban-todo-card={card.id}
									key={card.id}
									onClick={() => route.go({ card: card.id })}
									title={card.title}
									type="button"
								>
									{`#${card.number} ${card.title}`}
								</button>
							))}
						</div>
					))}
				</section>
			)}
			{write !== undefined && sheet.isOpen(NEW_CARD) ? (
				<SheetFrame onClose={sheet.close} title={t("newCard")}>
					<NewCardForm
						board={thing}
						cards={cards}
						onCancel={sheet.close}
						onCreated={(id) => {
							sheet.close();
							route.go({ card: id });
						}}
						statuses={statuses}
						write={write}
					/>
				</SheetFrame>
			) : null}
			{cards.length === 0 ? (
				<div className={styles.empty} data-kanban-empty="">
					<Heading level={3} size={5}>
						{t("empty")}
					</Heading>
					<Text className={styles.meta}>{t("emptyHow")}</Text>
					{write === undefined ? null : (
						<QuickCapture
							board={thing}
							onCreated={(id) => route.go({ card: id })}
							statuses={statuses}
							write={write}
						/>
					)}
				</div>
			) : null}
			<ErrorLine text={refusal ?? action.error} />
			{/* biome-ignore lint/a11y/noStaticElementInteractions: Escape from any card or the panel closes the panel. */}
			<div className={styles.layout} data-open={selectedCard === undefined ? undefined : ""} onKeyDown={onKeyDown}>
				<div className={styles.columns} data-kanban-columns="">
					{statuses.map((status) => {
						const column = visible
							.filter((card) => card.status === status.id)
							.sort((a, b) => a.order - b.order || a.number - b.number);
						const takes = write !== undefined && dragged !== undefined;
						return (
							// biome-ignore lint/a11y/noStaticElementInteractions: a drop target; the card's Column field does the same by keyboard.
							<section
								className={styles.column}
								data-kanban-column={status.id}
								data-over={takes && over === status.id ? "" : undefined}
								data-stage={status.stage}
								key={status.id}
								onDragLeave={(event: DragEvent<HTMLElement>) => {
									if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(undefined);
								}}
								onDragOver={(event) => {
									if (!takes) return;
									event.preventDefault();
									if (over !== status.id) setOver(status.id);
								}}
								onDrop={(event) => {
									if (!takes) return;
									event.preventDefault();
									void drop(status);
								}}
							>
								<header className={styles.columnHead}>
									<span aria-hidden="true" className={styles.stageDot} />
									<Heading level={3} size={6}>
										{status.name}
									</Heading>
									<span className={styles.count} data-kanban-column-count={status.id}>
										{column.length}
									</span>
								</header>
								<div className={styles.cards}>
									{column.length === 0 && !(adding && status.id === backlog) ? (
										<Text className={styles.emptyColumn}>
											{filter.trim() === "" ? t(EMPTY_COLUMN[status.stage]) : t("noMatch")}
										</Text>
									) : (
										column.map((card) => (
											<CardTile
												card={card}
												cards={cards}
												dragging={dragged === card.id}
												key={card.id}
												now={now}
												onDrag={write === undefined ? undefined : setDragged}
												onOpen={() => route.go({ card: card.id })}
												onStart={
													write === undefined || action.pending || !startable(card, cards, statuses)
														? undefined
														: () => void start(card)
												}
												open={card.id === selected}
												statuses={statuses}
											/>
										))
									)}
								</div>
								{write === undefined || status.id !== backlog || cards.length === 0 ? null : adding ? (
									<QuickCapture
										board={thing}
										onCancel={() => setAdding(false)}
										onCreated={() => undefined}
										statuses={statuses}
										write={write}
									/>
								) : (
									<button
										className={styles.addCard}
										data-kanban-quick-add=""
										onClick={() => setAdding(true)}
										type="button"
									>
										<AddIcon />
										<span>{t("quickAdd")}</span>
									</button>
								)}
							</section>
						);
					})}
				</div>
				{selectedCard === undefined ? null : (
					<CardDetail
						board={thing}
						card={selectedCard}
						cards={cards}
						key={selectedCard.id}
						onClose={() => route.go({ card: null })}
						changes={changes}
						comment={words.comment}
						notes={words.notes}
						onComment={words.setComment}
						onNotes={words.setNotes}
						onChanges={(path) => {
							setStartAt(path);
							route.go({ card: selectedCard.id, changes: true });
						}}
						read={read}
						statuses={statuses}
						workspace={workspace}
						write={write}
					/>
				)}
			</div>
		</div>
	);
	return (
		<>
			{page}
			{behind}
		</>
	);
}

/** The open review of `card`, answered where its changes end. */
function OpenReview({
	card,
	read,
	statuses,
	write,
	boxRef,
	...box
}: {
	readonly card: Card;
	readonly read: ReadAccess;
	readonly statuses: readonly Status[];
	readonly write: WriteAccess | undefined;
	readonly boxRef: (box: HTMLElement | null) => void;
	readonly text: string;
	readonly onText: (text: string) => void;
	readonly notes: readonly Note[];
	readonly onNotes: (notes: readonly Note[]) => void;
}) {
	const waits = stageOf(statuses, card.status) === "review" && !card.archived;
	const asks = asksOf(card, statuses);
	const review = useReviews(waits ? read : undefined, waits ? [card] : [])?.find((row) => row.card === card.id);
	return !waits || review === undefined ? null : (
		<div className={styles.reviewBox} data-kanban-changes-review="">
			<ReviewHead />
			<ReviewAnswer landOnly={write !== undefined && asks !== undefined} otherwise={null} request={review.request} />
			{write === undefined || asks === undefined ? null : (
				<>
					<Or />
					<div className={styles.answerBox} ref={boxRef}>
						<CommentBox asks={asks} card={card} write={write} {...box} />
					</div>
				</>
			)}
		</div>
	);
}

/** The top of a review: that the card waits for the person. */
function ReviewHead() {
	const { t } = useMessages(messages);
	return (
		<div className={styles.reviewHead} data-kanban-card-job="">
			<StateLine line={{ tone: "warning", text: t("waitsForYou") }} />
		</div>
	);
}

/** Between the two answers to a review. */
function Or() {
	const { t } = useMessages(messages);
	return <div className={styles.or}>{t("or")}</div>;
}

/** The column a comment puts `card` back in; undefined where it stays. */
function asksOf(card: Card, statuses: readonly Status[]): string | undefined {
	return comesBack(card, statuses) ? statuses.find((status) => status.stage === "working")?.name : undefined;
}

/** What an empty column is for, by its stage. */
const EMPTY_COLUMN = {
	backlog: "emptyBacklog",
	working: "emptyWorking",
	review: "emptyReview",
	done: "emptyDone",
} as const;

/** Whether a card shows under the filter: its number, title or a label has the words. */
function matches(card: Card, filter: string): boolean {
	const words = filter.trim().toLowerCase();
	return words === "" || `#${card.number} ${card.title} ${card.labels.join(" ")}`.toLowerCase().includes(words);
}

/** What pressing start on `card` does, in the button's words: `first` for one that has not failed or stopped. */
function startWord(card: Card, statuses: readonly Status[], first: "start" | "startShort") {
	if (card.problem !== null) return "retry" as const;
	return hasStopped(card, statuses) ? ("goOn" as const) : first;
}

/** Whether Start (or Retry) would do something: an agent's card that waits, stopped or failed, with nothing under way. */
function startable(card: Card, cards: readonly Card[], statuses: readonly Status[]): boolean {
	const stage = stageOf(statuses, card.status);
	return (
		card.worker === "agent" &&
		card.job === null &&
		!card.archived &&
		!card.autoStart &&
		(stage === "backlog" ||
			(stage === "working" && (card.problem !== null || isIdle(card, statuses) || hasStopped(card, statuses)))) &&
		unfinishedBlockers(card, cards, statuses).length === 0
	);
}

/** One card in its column: press it to open its panel, drag it to another column, or start its agent. */
function CardTile({
	card,
	cards,
	statuses,
	now,
	open,
	dragging,
	onOpen,
	onDrag,
	onStart,
}: {
	readonly card: Card;
	readonly cards: readonly Card[];
	readonly statuses: readonly Status[];
	readonly now: number;
	readonly open: boolean;
	readonly dragging: boolean;
	readonly onOpen: () => void;
	readonly onDrag: ((card: string | undefined) => void) | undefined;
	readonly onStart: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const line = lineOf(card, cards, statuses, now, t);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: dragging is a shortcut; the card's Column field moves it too.
		<div
			className={styles.card}
			data-archived={card.archived ? "" : undefined}
			data-dragging={dragging ? "" : undefined}
			data-open={open ? "" : undefined}
			data-tone={line?.tone}
			draggable={onDrag !== undefined && !card.archived}
			onDragEnd={() => onDrag?.(undefined)}
			onDragStart={(event) => {
				event.dataTransfer.effectAllowed = "move";
				event.dataTransfer.setData("text/plain", `#${card.number} ${card.title}`);
				onDrag?.(card.id);
			}}
		>
			<button
				aria-expanded={open}
				aria-label={[t("openCard", card.number, card.title), line?.text].filter(Boolean).join(". ")}
				className={styles.cardOpen}
				data-kanban-card={card.id}
				onClick={onOpen}
				type="button"
			>
				<span className={styles.cardTitle}>{card.title}</span>
				{line === undefined ? null : <StateLine line={line} />}
				<span className={styles.cardFoot}>
					<span className={styles.cardNumber}>#{card.number}</span>
					{card.labels.map((label) => (
						<span className={styles.tag} key={label}>
							{label}
						</span>
					))}
					{card.comments.length > 0 ? (
						<span className={styles.cardNumber}>{t("commentCount", card.comments.length)}</span>
					) : null}
				</span>
			</button>
			{onStart === undefined ? null : (
				<button
					aria-label={`${t(startWord(card, statuses, "start"))}: #${card.number}`}
					className={styles.cardStart}
					data-kanban-tile-start={card.id}
					onClick={onStart}
					type="button"
				>
					{t(startWord(card, statuses, "startShort"))}
				</button>
			)}
		</div>
	);
}

/**
 * One field for a thought: the first line becomes the title, the rest the description. Enter adds it; Escape puts the
 * field away with its words, which are there when it opens again.
 */
function QuickCapture({
	board,
	statuses,
	write,
	onCreated,
	onCancel,
}: {
	readonly board: string;
	readonly statuses: readonly Status[];
	readonly write: WriteAccess;
	readonly onCreated: (id: string) => void;
	readonly onCancel?: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(write);
	const [text, setText] = usePageSlot(CaptureSlot, board);
	const submit = async () => {
		const trimmed = text.trim();
		if (trimmed === "") return;
		const [first, ...rest] = trimmed.split("\n");
		const title = (first ?? "").trim();
		if (title === "") return;
		const status = statuses.find((each) => each.stage === "backlog")?.id ?? statuses[0]?.id ?? "";
		const result = await action.run((ctx) =>
			write.create({ title, description: rest.join("\n").trim(), labels: [], blockedBy: [], status }, ctx),
		);
		if (result.kind === "done") {
			setText("");
			onCreated(result.value.id);
		}
	};
	return (
		<div className={styles.capture}>
			<textarea
				aria-label={t("capturePlaceholder")}
				// biome-ignore lint/a11y/noAutofocus: the person just pressed Add a card to type here.
				autoFocus={onCancel !== undefined}
				className={styles.captureField}
				data-kanban-capture=""
				onChange={(event) => setText(event.target.value)}
				onKeyDown={(event) => {
					// Enter while an input method composes picks its word; it is not the end of the thought.
					if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
						event.preventDefault();
						void submit();
					}
					if (event.key === "Escape" && !event.nativeEvent.isComposing && onCancel !== undefined) {
						event.preventDefault();
						onCancel();
					}
				}}
				placeholder={t("capturePlaceholder")}
				rows={2}
				value={text}
			/>
			<Text className={styles.hint}>{t("captureHint")}</Text>
			<ErrorLine text={action.error} />
			{onCancel === undefined ? null : (
				<div className={styles.actions}>
					<Button density="compact" hierarchy="secondary" onClick={() => void submit()} pending={action.pending}>
						{t("create")}
					</Button>
					<Button density="compact" hierarchy="tertiary" onClick={onCancel}>
						{t("captureDone")}
					</Button>
				</div>
			)}
		</div>
	);
}

/**
 * The form for a new card: a title is required; the other fields have sensible defaults. What is typed stays until the
 * card is made or Cancel is pressed: a sheet closed by a slip opens again as it was.
 */
function NewCardForm({
	board,
	statuses,
	cards,
	write,
	onCancel,
	onCreated,
}: {
	readonly board: string;
	readonly statuses: readonly Status[];
	readonly cards: readonly Card[];
	readonly write: WriteAccess;
	readonly onCancel: () => void;
	readonly onCreated: (id: string) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(write);
	const [kept, setDraft] = usePageSlot(NewCardSlot, board);
	const first = statuses.find((status) => status.stage === "backlog")?.id ?? statuses[0]?.id ?? "";
	const asked = kept ?? { title: "", description: "", labels: "", blockedBy: "", base: "", status: first };
	// The column it was meant for may be gone since.
	const draft = statuses.some((status) => status.id === asked.status) ? asked : { ...asked, status: first };
	const [localError, setLocalError] = useState<string | undefined>(undefined);
	const set = (patch: Partial<NewDraft>) => setDraft((now) => ({ ...(now ?? draft), ...patch }));
	const submit = async () => {
		const title = draft.title.trim();
		if (title === "") {
			setLocalError(t("errorCard"));
			return;
		}
		const blocked = parseBlockedBy(draft.blockedBy, cards);
		if (blocked.bad !== undefined) {
			setLocalError(t("errorBlockedNumber", blocked.bad));
			return;
		}
		setLocalError(undefined);
		const input: NewCard = {
			title,
			description: draft.description,
			labels: parseLabels(draft.labels),
			blockedBy: blocked.ids,
			status: draft.status,
			base: draft.base,
		};
		const result = await action.run((ctx) => write.create(input, ctx));
		if (result.kind !== "done") return;
		setDraft(null);
		onCreated(result.value.id);
	};
	return (
		<form
			className={styles.newForm}
			data-kanban-new-form=""
			onSubmit={(event) => {
				event.preventDefault();
				void submit();
			}}
		>
			<div className={styles.formGrid}>
				<label className={styles.field}>
					<span>{t("title")}</span>
					<input
						// biome-ignore lint/a11y/noAutofocus: the sheet was opened to type a title.
						autoFocus
						data-kanban-new-title=""
						disabled={action.pending}
						maxLength={200}
						onChange={(event) => set({ title: event.target.value })}
						required
						type="text"
						value={draft.title}
					/>
				</label>
				<label className={styles.field}>
					<span>{t("status")}</span>
					<select
						data-kanban-new-status=""
						disabled={action.pending}
						onChange={(event) => set({ status: event.target.value })}
						value={draft.status}
					>
						{statuses.map((status) => (
							<option key={status.id} value={status.id}>
								{status.name}
							</option>
						))}
					</select>
				</label>
			</div>
			<label className={styles.field}>
				<span>{t("description")}</span>
				<textarea
					data-kanban-new-description=""
					disabled={action.pending}
					rows={4}
					onChange={(event) => set({ description: event.target.value })}
					value={draft.description}
				/>
			</label>
			<div className={styles.formGrid}>
				<label className={styles.field}>
					<span>{t("labels")}</span>
					<input
						data-kanban-new-labels=""
						disabled={action.pending}
						onChange={(event) => set({ labels: event.target.value })}
						type="text"
						value={draft.labels}
					/>
				</label>
				<label className={styles.field}>
					<span>{t("blockedBy")}</span>
					<input
						data-kanban-new-blocked=""
						disabled={action.pending}
						onChange={(event) => set({ blockedBy: event.target.value })}
						placeholder="#1, #2"
						type="text"
						value={draft.blockedBy}
					/>
				</label>
			</div>
			<BaseField disabled={action.pending} onChange={(base) => set({ base })} value={draft.base} write={write} />
			<ErrorLine text={localError ?? action.error} />
			<div className={styles.actions}>
				<Button data-kanban-new-submit="" disabled={action.pending} hierarchy="primary" type="submit">
					{t("create")}
				</Button>
				<Button
					data-kanban-new-cancel=""
					disabled={action.pending}
					hierarchy="tertiary"
					onClick={() => {
						setDraft(null);
						onCancel();
					}}
					type="button"
				>
					{t("cancel")}
				</Button>
			</div>
		</form>
	);
}

/** One card's state, actions, description, work and comments, over the columns' end. */
function CardDetail({
	board,
	card,
	cards,
	read,
	statuses,
	workspace,
	write,
	changes,
	comment,
	onComment,
	notes,
	onNotes,
	onChanges,
	onClose,
}: {
	readonly comment: string;
	readonly onComment: (text: string) => void;
	readonly onNotes: (notes: readonly Note[]) => void;
	readonly changes: Changes;
	/** The notes on the changes that wait to be sent. */
	readonly notes: readonly Note[];
	readonly onChanges: (path?: string) => void;
	readonly board: BoardId;
	readonly workspace: WorkspaceId;
	readonly card: Card;
	readonly cards: readonly Card[];
	readonly read: ReadAccess | undefined;
	readonly statuses: readonly Status[];
	readonly write: WriteAccess | undefined;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(write);
	const [draft, setDraft] = useState<CardDraft | undefined>(undefined);
	const files = useCardFiles(card, read);
	const [localError, setLocalError] = useState<string | undefined>(undefined);
	const links = useLinks();
	// The panel's quiet line also follows the clock, not only the data.
	const now = useNow();
	const landing = useLandingChoice(workspace, board);
	const frame = useRef<HTMLDivElement>(null);
	const width = useWidth(PanelWidth, frame);
	const blockers = unfinishedBlockers(card, cards, statuses);
	const dependencyNumbers = card.blockedBy
		.map((id) => cards.find((each) => each.id === id)?.number)
		.filter((number): number is number => number !== undefined)
		.map((number) => `#${number}`);
	const who = (author: Author): string =>
		author.kind === "person"
			? author.name || t("byPerson", "Someone")
			: author.kind === "agent"
				? t("byAgent")
				: t("byServer");
	const startEdit = () => {
		setLocalError(undefined);
		setDraft({
			title: card.title,
			description: card.description,
			labels: card.labels.join(", "),
			blockedBy: dependencyNumbers.join(", "),
			base: card.base ?? "",
		});
	};
	const submitEdit = async () => {
		if (write === undefined || draft === undefined) return;
		const title = draft.title.trim();
		if (title === "") {
			setLocalError(t("errorCard"));
			return;
		}
		const blocked = parseBlockedBy(draft.blockedBy, cards);
		if (blocked.bad !== undefined) {
			setLocalError(t("errorBlockedNumber", blocked.bad));
			return;
		}
		setLocalError(undefined);
		const change: CardChange = {
			card: card.id,
			title,
			description: draft.description,
			labels: parseLabels(draft.labels),
			blockedBy: blocked.ids,
			// Only when it changed: a card at work refuses another branch, not a new title.
			...(draft.base.trim() === (card.base ?? "") ? {} : { base: draft.base }),
		};
		const result = await action.run((ctx) => write.edit(change, ctx));
		if (result.kind === "done") setDraft(undefined);
	};
	const move = async (status: string) => {
		if (write === undefined || status === card.status) return;
		setLocalError(undefined);
		await action.run((ctx) => write.move({ card: card.id, status }, ctx));
	};
	const archive = async () => {
		if (write === undefined) return;
		setLocalError(undefined);
		await action.run((ctx) => write.archive({ card: card.id, archived: !card.archived }, ctx));
	};
	const start = async () => {
		if (write === undefined) return;
		setLocalError(undefined);
		await action.run((ctx) => write.start({ card: card.id }, ctx));
	};
	const stop = async () => {
		if (write === undefined) return;
		setLocalError(undefined);
		await action.run((ctx) => write.stop({ card: card.id }, ctx));
	};
	const land = async () => {
		if (write === undefined) return;
		setLocalError(undefined);
		const { publish } = landing;
		await action.run((ctx) => write.land({ card: card.id, ...(publish === undefined ? {} : { publish }) }, ctx));
	};
	const column = statuses.find((status) => status.id === card.status);
	const stage = stageOf(statuses, card.status);
	const line = lineOf(card, cards, statuses, now, t);
	const inReview = stage === "review" && !card.archived;
	const reviews = useReviews(inReview ? read : undefined, inReview ? [card] : []);
	const review = inReview ? reviews?.find((row) => row.card === card.id) : undefined;
	// A landing that failed settled its request: the work still waits, so the panel offers to land it again itself.
	const landAgain = inReview && reviews !== undefined && review === undefined && card.worktree !== "";
	const pull = requestOf(card);
	// In Review the box is beside Land it, the two answers together. It never moves while something waits in it.
	const asks = write === undefined ? undefined : asksOf(card, statuses);
	const beside = inReview && asks !== undefined && !landAgain;
	const [boxBeside, setBoxBeside] = useState(beside);
	// The review says itself that the card waits; a failure keeps its own box above it.
	const headed = inReview && card.problem === null && (review !== undefined || boxBeside);
	const [drafting, setDrafting] = useState(false);
	if (!drafting && boxBeside !== beside) setBoxBeside(beside);
	const box =
		write === undefined ? null : (
			<CommentBox
				asks={asks}
				card={card}
				notes={notes}
				onDrafting={setDrafting}
				onNotes={onNotes}
				onOpenNote={onChanges}
				onText={onComment}
				text={comment}
				write={write}
			/>
		);
	const stopped = hasStopped(card, statuses);
	return (
		<div className={styles.detailFrame} ref={frame} style={width.style}>
			<Splitter edge="start" label={t("resizePanel")} of={width} />
			<aside className={styles.detail} data-kanban-card-panel={card.id}>
				<header className={styles.detailHead}>
					<div className={styles.detailTitle}>
						<span className={styles.detailWhere} data-stage={stage}>
							<span className={styles.cardNumber}>#{card.number}</span>
							<span className={styles.stagePill}>
								<span aria-hidden="true" className={styles.stageDot} />
								{write === undefined ? (
									<span>{column?.name ?? card.status}</span>
								) : (
									<select
										aria-label={t("status")}
										className={styles.columnPick}
										data-kanban-card-status=""
										disabled={action.pending}
										onChange={(event) => void move(event.target.value)}
										value={card.status}
									>
										{statuses.map((status) => (
											<option key={status.id} value={status.id}>
												{status.name}
											</option>
										))}
									</select>
								)}
							</span>
						</span>
						<Heading data-kanban-card-title="" level={3} size={5}>
							{card.title}
						</Heading>
						{card.labels.length > 0 ? (
							<span className={styles.tags}>
								{card.labels.map((label) => (
									<span className={styles.tag} key={label}>
										{label}
									</span>
								))}
							</span>
						) : null}
					</div>
					<IconButton aria-label={t("close")} data-kanban-card-close="" onClick={onClose}>
						<CloseIcon />
					</IconButton>
				</header>
				<div className={styles.cardBody}>
					<div className={styles.actions}>
						{write !== undefined && startable(card, cards, statuses) ? (
							<Button
								data-kanban-start=""
								density="compact"
								hierarchy="primary"
								onClick={() => void start()}
								pending={action.pending}
							>
								{t(startWord(card, statuses, "start"))}
							</Button>
						) : null}
						{card.session === null ? null : (
							<ButtonLink
								data-kanban-open-session=""
								density="compact"
								hierarchy="secondary"
								href={links.href({ kind: "workspace", workspace: card.session as never }, IN_CODING)}
							>
								{t("openSession")}
							</ButtonLink>
						)}
						{write !== undefined &&
						(card.job !== null || (stage === "working" && card.session !== null && !stopped)) ? (
							<Button
								data-kanban-stop=""
								density="compact"
								hierarchy="secondary"
								onClick={() => void stop()}
								pending={action.pending}
							>
								{t("stop")}
							</Button>
						) : null}
						{write !== undefined && card.autoStart ? (
							<Button
								data-kanban-unqueue=""
								density="compact"
								hierarchy="secondary"
								onClick={() => void stop()}
								pending={action.pending}
							>
								{t("unqueue")}
							</Button>
						) : null}
						{pull === undefined ? null : (
							<ButtonLink
								density="compact"
								hierarchy="secondary"
								href={pull.url}
								rel="noreferrer"
								target="_blank"
							>
								{pull.merge ? t("openMerge") : t("openPull")}
							</ButtonLink>
						)}
						{write === undefined || draft !== undefined ? null : (
							<Button data-kanban-edit="" density="compact" hierarchy="tertiary" onClick={startEdit}>
								{t("edit")}
							</Button>
						)}
						{write === undefined ? null : (
							<Button
								data-kanban-archive=""
								density="compact"
								hierarchy="tertiary"
								onClick={() => void archive()}
								pending={action.pending}
							>
								{card.archived ? t("unarchive") : t("archive")}
							</Button>
						)}
					</div>
					<ErrorLine text={localError ?? action.error} />
					{line === undefined || headed ? null : (
						<div className={styles.state} data-kanban-card-job="" data-tone={line.tone}>
							{card.problem === null ? (
								<StateLine line={line} />
							) : (
								<>
									<StateLine line={{ tone: "negative", text: t("whyFailed") }} />
									<pre className={styles.problem}>{card.problem}</pre>
								</>
							)}
							{line.tone === "warning" && isQuietLine(card, statuses, now) && card.progressAt !== null ? (
								<Text className={styles.meta} data-kanban-card-quiet="">
									{t(
										"quiet",
										new Date(card.progressAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
									)}
									{card.progress === "" ? "" : ` ${t("lastSaid", card.progress)}`}
								</Text>
							) : null}
							{stopped ? <Text className={styles.meta}>{t("stoppedHint")}</Text> : null}
							{line.tone === "live" && card.progressAt !== null ? (
								<Text className={styles.meta}>{t("saidAt", agoOf(card.progressAt, now, t))}</Text>
							) : null}
						</div>
					)}
					{review === undefined && !boxBeside ? null : (
						<div
							className={styles.reviewBox}
							data-bare={review === undefined && !headed ? "" : undefined}
							data-kanban-card-review={review?.request ?? ""}
						>
							{headed ? <ReviewHead /> : null}
							{review === undefined ? null : (
								<ReviewAnswer
									landOnly={asks !== undefined}
									otherwise={<Text className={styles.meta}>{t("reviewElsewhere")}</Text>}
									request={review.request}
								/>
							)}
							{boxBeside ? (
								<>
									{review === undefined ? null : <Or />}
									{box}
								</>
							) : null}
						</div>
					)}
					{write !== undefined && landAgain ? (
						<div className={styles.landRow}>
							<LandingField choice={landing} disabled={action.pending} />
							<Button
								data-kanban-land=""
								hierarchy="primary"
								onClick={() => void land()}
								pending={action.pending}
							>
								{card.problem !== null
									? t("landAgain")
									: landing.publish === "pr"
										? t("landOpensPr")
										: t("landIt")}
							</Button>
						</div>
					) : null}
					{draft === undefined ? (
						<Text
							className={card.description.trim() === "" ? styles.meta : styles.description}
							data-kanban-card-description=""
						>
							{card.description.trim() === "" ? t("noDescription") : card.description}
						</Text>
					) : (
						<div className={styles.editForm}>
							<label className={styles.field}>
								<span>{t("title")}</span>
								<input
									data-kanban-edit-title=""
									disabled={action.pending}
									onChange={(event) => setDraft({ ...draft, title: event.target.value })}
									type="text"
									value={draft.title}
								/>
							</label>
							<label className={styles.field}>
								<span>{t("description")}</span>
								<textarea
									data-kanban-edit-description=""
									disabled={action.pending}
									rows={5}
									onChange={(event) => setDraft({ ...draft, description: event.target.value })}
									value={draft.description}
								/>
							</label>
							<label className={styles.field}>
								<span>{t("labels")}</span>
								<input
									data-kanban-edit-labels=""
									disabled={action.pending}
									onChange={(event) => setDraft({ ...draft, labels: event.target.value })}
									type="text"
									value={draft.labels}
								/>
							</label>
							<label className={styles.field}>
								<span>{t("blockedBy")}</span>
								<input
									data-kanban-edit-blocked=""
									disabled={action.pending}
									onChange={(event) => setDraft({ ...draft, blockedBy: event.target.value })}
									placeholder="#1, #2"
									type="text"
									value={draft.blockedBy}
								/>
							</label>
							{write === undefined ? null : (
								<BaseField
									disabled={action.pending}
									onChange={(base) => setDraft({ ...draft, base })}
									value={draft.base}
									write={write}
								/>
							)}
							<div className={styles.actions}>
								<Button
									data-kanban-edit-save=""
									disabled={action.pending}
									hierarchy="primary"
									onClick={() => void submitEdit()}
									type="button"
								>
									{t("save")}
								</Button>
								<Button
									data-kanban-edit-cancel=""
									disabled={action.pending}
									hierarchy="tertiary"
									onClick={() => setDraft(undefined)}
									type="button"
								>
									{t("cancel")}
								</Button>
							</div>
						</div>
					)}
					{card.base === undefined ? null : (
						<Text className={styles.depends} data-kanban-card-base="">
							{t("basedOn", card.base)}
						</Text>
					)}
					{dependencyNumbers.length > 0 ? (
						<Text className={styles.depends} data-kanban-card-dependencies="">
							{blockers.length > 0
								? t("blocked", cardNumbers(blockers))
								: t("dependsOn", dependencyNumbers.join(", "))}
						</Text>
					) : null}
					{read === undefined || card.worktree === "" ? null : (
						<ChangesSummary changes={changes} notes={notes.length} onOpen={onChanges} />
					)}
					{read === undefined ? null : <OwnFiles card={card} files={files} write={write} />}
					<section className={styles.comments} data-kanban-comments="">
						<Heading level={4} size={6}>
							{t("commentsHeading", card.comments.length)}
						</Heading>
						{card.comments.length === 0 ? (
							<Text className={styles.meta}>{t("noComments")}</Text>
						) : (
							<ul className={styles.commentList}>
								{card.comments.map((entry) => (
									<li className={styles.comment} data-kanban-comment={entry.id} key={entry.id}>
										<span className={styles.commentAuthor}>
											{who(entry.author)} <span className={styles.commentAt}>{agoOf(entry.at, now, t)}</span>
										</span>
										{entry.text === "" ? null : <Text className={styles.commentText}>{entry.text}</Text>}
										{entry.files === undefined || files.rows === undefined ? null : (
											<ul className={styles.attachmentList}>
												{entry.files.map((id) => {
													const file = files.rows?.find((each) => each.attachment === id);
													return file === undefined ? (
														<li className={styles.commentAt} key={id}>
															{t("commentFileGone")}
														</li>
													) : (
														<FileRow file={file} files={files} key={id} write={write} />
													);
												})}
											</ul>
										)}
									</li>
								))}
							</ul>
						)}
						{boxBeside ? null : box}
					</section>
				</div>
			</aside>
		</div>
	);
}

/** Whether the card's line is the quiet one: a blocker or a review outranks it. */
function isQuietLine(card: Card, statuses: readonly Status[], now: number): boolean {
	return stewardNeeds([card], statuses, now).quiet.length > 0;
}

/** Labels from a comma-separated field. */
function parseLabels(text: string): string[] {
	return text
		.split(",")
		.map((label) => label.trim())
		.filter((label) => label !== "");
}

/** Card numbers as card ids on this board; an unknown token is reported back for the form to explain. */
function parseBlockedBy(text: string, cards: readonly Card[]): { readonly ids: string[]; readonly bad?: string } {
	if (text.trim() === "") return { ids: [] };
	const ids: string[] = [];
	for (const raw of text.split(",")) {
		const token = raw.trim();
		if (token === "") continue;
		const match = /^#?(\d+)$/.exec(token);
		if (match === null) return { ids: [], bad: token };
		const number = Number(match[1]);
		const found = cards.find((card) => card.number === number);
		if (found === undefined) return { ids: [], bad: token };
		if (!ids.includes(found.id)) ids.push(found.id);
	}
	return { ids };
}
