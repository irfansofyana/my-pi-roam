// The Kanban plugin's page: a board's columns of cards, a new-card form, and the open card beside them. The page
// writes through the board's `write` tick only; a viewer gets the columns and cards with no controls that change
// them.

import { Button, Heading, Stack, Text } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	type RouteShape,
	type ThingViewProps,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import styles from "./board.module.css";
import {
	ATTACHMENT_BYTES_MAX,
	ATTACHMENT_PART_CHARS,
	type Author,
	type BoardKind,
	type Card,
	type CardChange,
	type NewCard,
	type Status,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { cardNumbers, QUIET_MS, stageOf, unfinishedBlockers } from "./rules.ts";
import { useNow } from "./use-now.ts";

/** What the board view reads: its columns and cards, in the hold's first answer. */
export const BOARD_READ = ["statuses", "cards"] as const;

/** The board view's piece of the address: no card, or one card panel open. */
export type BoardMode = { readonly card: string | null };

/** Parses `card/<id>` in the board's address; no segments means no card open. */
export const BoardRoute: RouteShape<BoardMode> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: { card: null }, inner: [] };
		if (segments.length === 2 && segments[0] === "card" && segments[1] !== "") {
			return { value: { card: segments[1]! }, inner: [] };
		}
		return undefined;
	},
	format: (mode) => (mode.card === null ? [] : ["card", mode.card]),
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
};
type NewDraft = CardDraft & { readonly status: string };

/** The board's columns, cards and open-card panel. */
export function BoardScreen({ held, route }: BoardScreenProps) {
	const { t } = useMessages(messages);
	const { statuses, cards } = held.data;
	const write = held.can.write;
	const read = held.can.read;
	const [creating, setCreating] = useState(false);
	const selected = route.value.card ?? undefined;
	const [showArchived, setShowArchived] = useState(false);
	const visible = showArchived ? cards : cards.filter((card) => !card.archived);
	const selectedCard = selected === undefined ? undefined : cards.find((card) => card.id === selected);
	const active = cards.filter((card) => !card.archived);
	// The clock ticks, so a card that goes quiet redraws without any data change.
	const now = useNow();
	// What needs a person, computed and never stored: a failure, a silenced agent, a card waiting to be landed.
	const failedCards = active.filter((card) => card.problem !== null);
	const quietCards = active.filter(
		(card) =>
			card.problem === null &&
			stageOf(statuses, card.status) === "working" &&
			card.progressAt !== null &&
			now - card.progressAt > QUIET_MS,
	);
	const reviewCards = active.filter((card) => card.problem === null && stageOf(statuses, card.status) === "review");
	/** The To do strip: one row of chips per reason a card needs a person, each opening that card. */
	const toDo = (failed: readonly Card[], quiet: readonly Card[], review: readonly Card[]) => {
		const groups = [
			{ key: "failed", label: t("todoFailed", failed.length), list: failed },
			{ key: "quiet", label: t("todoQuiet", quiet.length), list: quiet },
			{ key: "review", label: t("todoReview", review.length), list: review },
		].filter((group) => group.list.length > 0);
		if (groups.length === 0) return null;
		return (
			<section className={styles.todo} data-kanban-todo="">
				<Heading level={3} size={6}>
					{t("todo")}
				</Heading>
				{groups.map((group) => (
					<div className={styles.todoGroup} data-kanban-todo-group={group.key} key={group.key}>
						<span className={styles.todoLabel}>{group.label}</span>
						{group.list.map((card) => (
							<button
								className={styles.todoChip}
								data-kanban-todo-card={card.id}
								key={card.id}
								onClick={() => route.go({ card: card.id })}
								type="button"
							>
								{`#${card.number} ${card.title}`}
							</button>
						))}
					</div>
				))}
			</section>
		);
	};
	return (
		<div className={styles.board} data-kanban-board="">
			<header className={styles.head}>
				<Stack gap="xxSmall">
					<Heading data-kanban-title="" level={2} size={3}>
						{t("kindTitle")}
					</Heading>
					<Text className={styles.meta} data-kanban-summary="">
						{t("boardSummary", active.length, statuses.length)}
					</Text>
				</Stack>
				<Stack align="center" direction="row" gap="small" wrap="wrap">
					<label className={styles.toggle}>
						<input
							checked={showArchived}
							data-kanban-show-archived=""
							onChange={(event) => setShowArchived(event.target.checked)}
							type="checkbox"
						/>
						<span>{t("showArchived")}</span>
					</label>
					{write === undefined ? null : (
						<Button data-kanban-new="" hierarchy="primary" onClick={() => setCreating(true)}>
							{t("newCard")}
						</Button>
					)}
				</Stack>
			</header>
			{toDo(failedCards, quietCards, reviewCards)}
			{creating && write !== undefined ? (
				<NewCardForm
					cards={cards}
					onCancel={() => setCreating(false)}
					onCreated={(id) => {
						setCreating(false);
						route.go({ card: id });
					}}
					statuses={statuses}
					write={write}
				/>
			) : null}
			{cards.length === 0 ? (
				<div className={styles.empty} data-kanban-empty="">
					<Text>{t("empty")}</Text>
					{write === undefined ? null : (
						<QuickCapture onCreated={(id) => route.go({ card: id })} statuses={statuses} write={write} />
					)}
				</div>
			) : null}
			<div className={styles.layout}>
				<div className={styles.columns} data-kanban-columns="">
					{statuses.map((status) => {
						const column = visible
							.filter((card) => card.status === status.id)
							.sort((a, b) => a.order - b.order || a.number - b.number);
						return (
							<section className={styles.column} data-kanban-column={status.id} key={status.id}>
								<header className={styles.columnHead}>
									<Heading level={3} size={5}>
										{status.name}
									</Heading>
									<span className={styles.count} data-kanban-column-count={status.id}>
										{column.length}
									</span>
								</header>
								<div className={styles.cards}>
									{column.length === 0 ? (
										<Text className={styles.emptyColumn}>{t("emptyColumn")}</Text>
									) : (
										column.map((card) => {
											const blockers = unfinishedBlockers(card, cards, statuses);
											return (
												<CardTile
													blocked={blockers.length > 0 ? t("blocked", cardNumbers(blockers)) : undefined}
													card={card}
													key={card.id}
													onOpen={() => route.go({ card: card.id })}
												/>
											);
										})
									)}
								</div>
							</section>
						);
					})}
				</div>
				{selectedCard === undefined ? null : (
					<CardDetail
						card={selectedCard}
						cards={cards}
						key={selectedCard.id}
						onClose={() => route.go({ card: null })}
						read={read}
						statuses={statuses}
						write={write}
					/>
				)}
			</div>
		</div>
	);
}

/** One card in its column: a button that opens the card's panel. */
function CardTile({
	card,
	blocked,
	onOpen,
}: {
	readonly card: Card;
	readonly blocked: string | undefined;
	readonly onOpen: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<button
			aria-label={t("openCard", card.number, card.title)}
			className={`${styles.card} ${card.archived ? styles.cardArchived : ""}`}
			data-kanban-card={card.id}
			onClick={onOpen}
			type="button"
		>
			<span className={styles.cardTop}>
				<span className={styles.cardNumber}>#{card.number}</span>
				<span className={styles.cardTitle}>{card.title}</span>
			</span>
			{card.labels.length > 0 ? (
				<span className={styles.tags}>
					{card.labels.map((label) => (
						<span className={styles.tag} key={label}>
							{label}
						</span>
					))}
				</span>
			) : null}
			{blocked === undefined &&
			!card.archived &&
			card.problem === null &&
			card.job === null &&
			!card.autoStart ? null : (
				<span className={styles.cardState}>
					{blocked === undefined ? null : <span className={styles.blocked}>{blocked}</span>}
					{card.problem === null ? null : <span className={styles.blocked}>{t("whyFailed")}</span>}
					{card.job === null ? null : <span className={styles.archived}>{t("starting", card.job.step)}</span>}
					{card.autoStart ? <span className={styles.archived}>{t("queued")}</span> : null}
					{card.archived ? <span className={styles.archived}>{t("archived")}</span> : null}
				</span>
			)}
			{card.comments.length > 0 ? (
				<span className={styles.cardMeta}>{t("commentCount", card.comments.length)}</span>
			) : null}
		</button>
	);
}

/** The form for a new card: a title is required; the other fields have sensible defaults. */
/** One field for a thought: the first line becomes the title, the rest the description. Enter adds it. */
function QuickCapture({
	statuses,
	write,
	onCreated,
}: {
	readonly statuses: readonly Status[];
	readonly write: WriteAccess;
	readonly onCreated: (id: string) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(write);
	const [text, setText] = useState("");
	const [localError, setLocalError] = useState<string | undefined>(undefined);
	const submit = async () => {
		const trimmed = text.trim();
		if (trimmed === "") return;
		const [first, ...rest] = trimmed.split("\n");
		const title = (first ?? "").trim();
		if (title === "") return;
		setLocalError(undefined);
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
				className={styles.captureField}
				data-kanban-capture=""
				onChange={(event) => setText(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Enter" && !event.shiftKey) {
						event.preventDefault();
						void submit();
					}
				}}
				placeholder={t("capturePlaceholder")}
				rows={2}
				value={text}
			/>
			<Text className={styles.meta}>{t("captureHint")}</Text>
			<ErrorLine text={localError ?? action.error} />
		</div>
	);
}

function NewCardForm({
	statuses,
	cards,
	write,
	onCancel,
	onCreated,
}: {
	readonly statuses: readonly Status[];
	readonly cards: readonly Card[];
	readonly write: WriteAccess;
	readonly onCancel: () => void;
	readonly onCreated: (id: string) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(write);
	const [draft, setDraft] = useState<NewDraft>(() => ({
		title: "",
		description: "",
		labels: "",
		blockedBy: "",
		status: statuses.find((status) => status.stage === "backlog")?.id ?? statuses[0]?.id ?? "",
	}));
	const [localError, setLocalError] = useState<string | undefined>(undefined);
	const set = (patch: Partial<NewDraft>) => setDraft((now) => ({ ...now, ...patch }));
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
		};
		const result = await action.run((ctx) => write.create(input, ctx));
		if (result.kind === "done") onCreated(result.value.id);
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
			<Heading level={3} size={5}>
				{t("newCard")}
			</Heading>
			<div className={styles.formGrid}>
				<label className={styles.field}>
					<span>{t("title")}</span>
					<input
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
			<ErrorLine text={localError ?? action.error} />
			<div className={styles.actions}>
				<Button data-kanban-new-submit="" disabled={action.pending} hierarchy="primary" type="submit">
					{t("create")}
				</Button>
				<Button
					data-kanban-new-cancel=""
					disabled={action.pending}
					hierarchy="tertiary"
					onClick={onCancel}
					type="button"
				>
					{t("cancel")}
				</Button>
			</div>
		</form>
	);
}

/** One card's description, comments and actions, drawn beside the columns. */
function CardDetail({
	card,
	cards,
	read,
	statuses,
	write,
	onClose,
}: {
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
	const [comment, setComment] = useState("");
	const [localError, setLocalError] = useState<string | undefined>(undefined);
	// The panel's quiet line also follows the clock, not only the data.
	const now = useNow();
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
		};
		const result = await action.run((ctx) => write.edit(change, ctx));
		if (result.kind === "done") setDraft(undefined);
	};
	const move = async (status: string) => {
		if (write === undefined || status === card.status) return;
		setLocalError(undefined);
		await action.run((ctx) => write.move({ card: card.id, status }, ctx));
	};
	const addComment = async () => {
		if (write === undefined) return;
		if (comment.trim() === "") {
			setLocalError(t("errorComment"));
			return;
		}
		setLocalError(undefined);
		const result = await action.run((ctx) => write.comment({ card: card.id, text: comment }, ctx));
		if (result.kind === "done") setComment("");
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
	const column = statuses.find((status) => status.id === card.status);
	const stage = stageOf(statuses, card.status);
	return (
		<aside className={styles.detail} data-kanban-card-panel={card.id}>
			<header className={styles.detailHead}>
				<Stack gap="xxSmall">
					<span className={styles.cardNumber}>#{card.number}</span>
					<Heading data-kanban-card-title="" level={3} size={4}>
						{card.title}
					</Heading>
					{card.archived ? <span className={styles.archived}>{t("archived")}</span> : null}
				</Stack>
				<Button data-kanban-card-close="" hierarchy="tertiary" onClick={onClose} type="button">
					{t("close")}
				</Button>
			</header>
			<div className={styles.cardBody}>
				{draft === undefined ? (
					<Text className={styles.description} data-kanban-card-description="">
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
				{card.labels.length > 0 ? (
					<span className={styles.tags}>
						{card.labels.map((label) => (
							<span className={styles.tag} key={label}>
								{label}
							</span>
						))}
					</span>
				) : null}
				{dependencyNumbers.length > 0 ? (
					<Text className={styles.depends} data-kanban-card-dependencies="">
						{blockers.length > 0
							? t("blocked", cardNumbers(blockers))
							: t("dependsOn", dependencyNumbers.join(", "))}
					</Text>
				) : null}
				<div className={styles.controls}>
					{write === undefined ? (
						<Text className={styles.meta} data-kanban-card-status="">
							{column?.name ?? card.status}
						</Text>
					) : (
						<label className={styles.field}>
							<span>{t("status")}</span>
							<select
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
						</label>
					)}
					{write === undefined ? null : (
						<div className={styles.actions}>
							{card.worker === "agent" &&
							(card.problem !== null || stage === "backlog") &&
							card.job === null &&
							!card.archived ? (
								<Button
									data-kanban-start=""
									disabled={action.pending}
									hierarchy="primary"
									onClick={() => void start()}
									type="button"
								>
									{card.problem === null ? t("start") : t("retry")}
								</Button>
							) : null}
							{card.session !== null || card.job !== null ? (
								<Button
									data-kanban-stop=""
									disabled={action.pending}
									hierarchy="tertiary"
									onClick={() => void stop()}
									type="button"
								>
									{t("stop")}
								</Button>
							) : null}
							{draft === undefined ? (
								<Button data-kanban-edit="" hierarchy="secondary" onClick={startEdit} type="button">
									{t("edit")}
								</Button>
							) : null}
							<Button
								data-kanban-archive=""
								hierarchy="tertiary"
								onClick={() => void archive()}
								pending={action.pending}
								type="button"
							>
								{card.archived ? t("unarchive") : t("archive")}
							</Button>
						</div>
					)}
				</div>
				<AttachmentsSection card={card} read={read} write={write} />
				{read === undefined || card.worktree === "" ? null : (
					<ChangesSection
						card={card}
						onNotes={(text) => setComment((now) => (now === "" ? text : `${now}\n${text}`))}
						read={read}
					/>
				)}
				{stage === "working" && card.progressAt !== null && now - card.progressAt > QUIET_MS ? (
					<Text className={styles.meta} data-kanban-card-quiet="">
						{t("quiet", new Date(card.progressAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))}
					</Text>
				) : null}
				{card.job === null && card.problem === null && card.progress === "" ? null : (
					<Text className={styles.meta} data-kanban-card-job="">
						{card.problem !== null
							? t("problem", card.problem)
							: card.job !== null
								? t("starting", card.job.step)
								: card.progress === "Stopped"
									? t("stopped")
									: card.progress === "Queued" && card.autoStart
										? t("queued")
										: t("progress", card.progress)}
					</Text>
				)}
				<ErrorLine text={localError ?? action.error} />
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
									<span className={styles.commentAuthor}>{who(entry.author)}</span>
									<Text className={styles.commentText}>{entry.text}</Text>
								</li>
							))}
						</ul>
					)}
					{write === undefined ? null : (
						<div className={styles.commentForm}>
							<label className={styles.field}>
								<span>{t("comment")}</span>
								<textarea
									data-kanban-comment-input=""
									disabled={action.pending}
									onChange={(event) => setComment(event.target.value)}
									placeholder={t("commentPlaceholder")}
									rows={3}
									value={comment}
								/>
							</label>
							<div className={styles.actions}>
								<Button
									data-kanban-comment-submit=""
									disabled={action.pending}
									hierarchy="secondary"
									onClick={() => void addComment()}
									type="button"
								>
									{t("sendComment")}
								</Button>
							</div>
						</div>
					)}
				</section>
			</div>
		</aside>
	);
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

/** A card's changes as the board answers them: files with their counts and the patch, bounded. */
type ChangesView = {
	readonly branch: string;
	readonly base: string;
	readonly files: readonly {
		readonly path: string;
		readonly additions: number | null;
		readonly deletions: number | null;
		readonly status: string;
	}[];
	readonly patch: string;
	readonly truncated: boolean;
};

/** What a card changed: its files with counts, and the patch of the file picked. Read on request, not on every open. */
function ChangesSection({
	card,
	read,
	onNotes,
}: {
	readonly card: Card;
	readonly read: ReadAccess;
	readonly onNotes: (text: string) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [changes, setChanges] = useState<ChangesView | undefined>(undefined);
	const [picked, setPicked] = useState<string | undefined>(undefined);
	const [notes, setNotes] = useState<readonly { path: string; line: number; text: string }[]>([]);
	const [asking, setAsking] = useState<{ index: number; line: number } | undefined>(undefined);
	const [side, setSide] = useState(false);
	const [noteText, setNoteText] = useState("");
	const load = async () => {
		const done = await action.overlap((ctx) => read.changes({ card: card.id }, ctx));
		if (done.kind === "done") {
			setChanges(done.value);
			setPicked(done.value.files[0]?.path);
		}
	};
	if (changes === undefined) {
		return (
			<section className={styles.changes} data-kanban-changes="">
				<Button
					density="compact"
					data-kanban-changes-load=""
					disabled={action.pending}
					hierarchy="secondary"
					onClick={() => void load()}
					type="button"
				>
					{t("changesShow")}
				</Button>
			</section>
		);
	}
	const patch = sectionOf(changes.patch, picked);
	return (
		<section className={styles.changes} data-kanban-changes="">
			<Heading level={4} size={6}>
				{t("changesHeading", changes.files.length)}
			</Heading>
			<ul className={styles.changeFiles}>
				{changes.files.map((file) => (
					<li key={file.path}>
						<button
							className={file.path === picked ? styles.changeFilePicked : styles.changeFile}
							data-kanban-change-file={file.path}
							onClick={() => setPicked(file.path)}
							type="button"
						>
							<span className={styles.changePath}>{file.path}</span>
							<span className={styles.changeCounts}>
								{file.additions === null ? t("changesBinary") : `+${file.additions} −${file.deletions ?? 0}`}
							</span>
						</button>
					</li>
				))}
			</ul>
			<label className={styles.toggleRow}>
				<input
					checked={side}
					data-kanban-changes-side=""
					onChange={(event) => setSide(event.target.checked)}
					type="checkbox"
				/>
				<span>{t("changesSide")}</span>
			</label>
			{changes.truncated ? <Text className={styles.meta}>{t("changesCut")}</Text> : null}
			{side ? (
				<div className={styles.sideBySide} data-kanban-patch-side="">
					{sideBySide(patch).map((row, at) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a diff's rows are positional.
						<div className={styles.sideRow} key={`${picked}-side-${at}`}>
							<pre className={styles.sideCell}>{row.left ?? ""}</pre>
							<pre className={styles.sideCell}>{row.right ?? ""}</pre>
						</div>
					))}
				</div>
			) : null}
			<div className={styles.patch} data-kanban-patch="">
				{patch === "" ? (
					<span>{t("changesNone")}</span>
				) : (
					(() => {
						// Each line's place in the file, not in the patch: the label and the note both name the line a
						// person would find in the source.
						const fileLines = linesOf(patch);
						return patch.split("\n").map((line, at) => {
							const fileLine = fileLines[at] ?? 0;
							return (
								// biome-ignore lint/suspicious/noArrayIndexKey: a diff's lines are positional.
								<div className={styles.patchLine} data-kanban-patch-line={at + 1} key={`${picked}-${at}`}>
									{fileLine === 0 ? (
										<span className={styles.noteGap} />
									) : (
										<button
											aria-label={t("noteLine", fileLine)}
											className={styles.noteButton}
											data-kanban-note-index={at + 1}
											data-kanban-note-line={fileLine}
											onClick={() => setAsking({ index: at + 1, line: fileLine })}
											type="button"
										>
											+
										</button>
									)}
									<span
										className={
											line.startsWith("+")
												? styles.patchAdd
												: line.startsWith("-")
													? styles.patchDel
													: undefined
										}
									>
										{line}
									</span>
								</div>
							);
						});
					})()
				)}
			</div>
			{asking === undefined ? null : (
				<form
					className={styles.noteForm}
					data-kanban-note-form=""
					onSubmit={(event) => {
						event.preventDefault();
						const text = noteText.trim();
						if (text === "" || picked === undefined) return;
						setNotes((now) => [...now, { path: picked, line: asking?.line ?? 1, text }]);
						setNoteText("");
						setAsking(undefined);
					}}
				>
					<input
						aria-label={t("noteText")}
						className={styles.noteInput}
						onChange={(event) => setNoteText(event.target.value)}
						value={noteText}
					/>
					<Button data-kanban-note-save="" density="compact" hierarchy="secondary" type="submit">
						{t("noteSave")}
					</Button>
				</form>
			)}
			{notes.length === 0 ? null : (
				<div className={styles.noteList} data-kanban-notes="">
					{notes.map((note) => (
						<div data-kanban-note={`${note.path}:${note.line}`} key={`${note.path}:${note.line}:${note.text}`}>
							{`${note.path}:${note.line} — ${note.text}`}
						</div>
					))}
					<Button
						density="compact"
						data-kanban-notes-to-comment=""
						hierarchy="tertiary"
						onClick={() => onNotes(notes.map((note) => `${note.path}:${note.line} — ${note.text}`).join("\n"))}
						type="button"
					>
						{t("notesToComment")}
					</Button>
				</div>
			)}
			<button className={styles.linkButton} data-kanban-changes-reload="" onClick={() => void load()} type="button">
				{t("changesReload")}
			</button>
		</section>
	);
}

/** Each patch line's line number in the file it belongs to (0 for a header), so a note names a real line. */
export function linesOf(patch: string): readonly number[] {
	const lines: number[] = [];
	let at = 0;
	for (const text of patch.split("\n")) {
		const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
		if (hunk !== null) {
			at = Number(hunk[1]);
			lines.push(0);
			continue;
		}
		if (
			text.startsWith("diff --git ") ||
			text.startsWith("index ") ||
			text.startsWith("--- ") ||
			text.startsWith("+++ ") ||
			text.startsWith("\\")
		) {
			lines.push(0);
			continue;
		}
		if (text.startsWith("-")) {
			lines.push(at);
			continue;
		}
		lines.push(at);
		at += 1;
	}
	return lines;
}

/** A patch laid side by side: context on both, removals left, additions right, paired by order inside a hunk. */
export function sideBySide(patch: string): readonly { left?: string; right?: string }[] {
	const rows: { left?: string; right?: string }[] = [];
	let removals: string[] = [];
	let additions: string[] = [];
	const flush = () => {
		for (let at = 0; at < Math.max(removals.length, additions.length); at += 1) {
			rows.push({ left: removals[at], right: additions[at] });
		}
		removals = [];
		additions = [];
	};
	for (const line of patch.split("\n")) {
		if (line.startsWith("diff --git ") || line.startsWith("@@") || line.startsWith("index ")) {
			flush();
			if (line.startsWith("@@")) rows.push({ left: line, right: line });
			continue;
		}
		if (line.startsWith("--- ") || line.startsWith("+++ ")) continue;
		if (line.startsWith("-")) removals.push(line);
		else if (line.startsWith("+")) additions.push(line);
		else {
			flush();
			rows.push({ left: line, right: line });
		}
	}
	flush();
	return rows;
}

/** One file's part of a unified diff: from its `diff --git` line to the next one. */
function sectionOf(patch: string, path: string | undefined): string {
	if (path === undefined || patch === "") return "";
	const parts = patch.split(/^diff --git /m);
	const found = parts.find((part) => part.startsWith(`a/${path} `) || part.includes(` b/${path}\n`));
	return found === undefined ? "" : `diff --git ${found}`.trimEnd();
}

/** A card's files: what it carries, and a field to add one. Bytes travel over the board's own methods, in parts. */
function AttachmentsSection({
	card,
	read,
	write,
}: {
	readonly card: Card;
	readonly read: ReadAccess | undefined;
	readonly write: WriteAccess | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [files, setFiles] = useState<readonly AttachmentRow[]>([]);
	const [shown, setShown] = useState<ReadonlyMap<string, string>>(new Map());
	const [problem, setProblem] = useState<string | undefined>(undefined);
	const [busy, setBusy] = useState(false);

	const load = async () => {
		if (read === undefined) return;
		const done = await action.overlap((ctx) => read.attachments({ card: card.id }, ctx));
		if (done.kind !== "done") return;
		setFiles(done.value);
		// Pictures small enough to inline are read part by part and shown.
		const images = done.value.filter((file) => file.type.startsWith("image/") && file.size <= IMAGE_INLINE_MAX);
		const next = new Map(shown);
		for (const image of images) {
			if (next.has(image.attachment)) continue;
			const parts: string[] = [];
			for (let part = 0; part < image.parts; part += 1) {
				const piece = await action.overlap((ctx) =>
					read.attachmentPart({ attachment: image.attachment, part }, ctx),
				);
				if (piece.kind !== "done") break;
				parts.push(piece.value);
			}
			if (parts.length === image.parts) next.set(image.attachment, `data:${image.type};base64,${parts.join("")}`);
		}
		setShown(next);
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: the list follows the card.
	useEffect(() => {
		void load();
	}, [card.id]);

	const upload = async (pick: FileList | null) => {
		if (pick === null || read === undefined || write === undefined) return;
		setBusy(true);
		setProblem(undefined);
		try {
			for (const file of [...pick]) {
				if (file.size > ATTACHMENT_BYTES_MAX) {
					setProblem(t("attachmentTooBig", Math.round(ATTACHMENT_BYTES_MAX / (1024 * 1024))));
					continue;
				}
				const bytes = new Uint8Array(await file.arrayBuffer());
				const checksum = await checksumOf(bytes);
				const started = await action.run((ctx) =>
					write.beginAttachment(
						{
							card: card.id,
							name: file.name || "pasted.png",
							type: file.type || "application/octet-stream",
							size: bytes.byteLength,
							checksum,
						},
						ctx,
					),
				);
				if (started.kind !== "done") {
					setProblem(started.kind === "failed" ? started.error : t("attachmentBusy"));
					continue;
				}
				const data = base64Of(bytes);
				for (let part = 0; part < started.value.parts; part += 1) {
					const slice = data.slice(part * ATTACHMENT_PART_CHARS, (part + 1) * ATTACHMENT_PART_CHARS);
					const sent = await action.run((ctx) =>
						write.putAttachmentPart({ attachment: started.value.attachment, part, data: slice }, ctx),
					);
					if (sent.kind !== "done") {
						setProblem(sent.kind === "failed" ? sent.error : t("attachmentBusy"));
						break;
					}
				}
			}
			await load();
		} finally {
			setBusy(false);
		}
	};

	// A screenshot pastes straight onto the open card, when the paste lands inside its panel; a paste into another
	// form (a new card's title, say) is left to that form.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the handler follows the card's writer.
	useEffect(() => {
		if (write === undefined) return;
		const onPaste = (event: ClipboardEvent) => {
			const target = event.target;
			if (!(target instanceof Element) || target.closest(`[data-kanban-card-panel="${card.id}"]`) === null) return;
			const picked = [...(event.clipboardData?.files ?? [])];
			if (picked.length === 0) return;
			event.preventDefault();
			void upload(picked as unknown as FileList);
		};
		document.addEventListener("paste", onPaste);
		return () => document.removeEventListener("paste", onPaste);
	}, [card.id, write]);

	if (read === undefined) return null;
	return (
		<section className={styles.attachments} data-kanban-attachments="">
			<Heading level={4} size={6}>
				{t("attachmentsHeading", files.length)}
			</Heading>
			{files.length === 0 ? (
				<Text className={styles.meta}>{t("attachmentsNone")}</Text>
			) : (
				<ul className={styles.attachmentList}>
					{files.map((file) => (
						<li className={styles.attachment} data-kanban-attachment={file.attachment} key={file.attachment}>
							{shown.has(file.attachment) ? (
								<img alt={file.name} className={styles.attachmentImage} src={shown.get(file.attachment)} />
							) : null}
							<span className={styles.attachmentName}>{file.name}</span>
							<span className={styles.changeCounts}>{prettySize(file.size)}</span>
							{write === undefined ? null : (
								<button
									className={styles.linkButton}
									data-kanban-attachment-drop={file.attachment}
									onClick={async () => {
										await action.run((ctx) => write.dropAttachment({ attachment: file.attachment }, ctx));
										await load();
									}}
									type="button"
								>
									{t("attachmentDrop")}
								</button>
							)}
						</li>
					))}
				</ul>
			)}
			{write === undefined ? null : (
				<label className={styles.attachField}>
					<span>{busy ? t("attachmentSending") : t("attachmentAdd")}</span>
					<input
						data-kanban-attachment-pick=""
						disabled={busy}
						onChange={(event) => {
							void upload(event.target.files);
							event.target.value = "";
						}}
						type="file"
					/>
				</label>
			)}
			<ErrorLine text={problem} />
		</section>
	);
}

/** A file as the board lists it. */
type AttachmentRow = {
	readonly attachment: string;
	readonly card: string;
	readonly name: string;
	readonly type: string;
	readonly size: number;
	readonly checksum: string;
	readonly parts: number;
};

/** The largest picture shown inline: bigger ones stay a named file. */
const IMAGE_INLINE_MAX = 2 * 1024 * 1024;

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

/** A size in words a person reads. */
function prettySize(size: number): string {
	if (size < 1024) return `${size} B`;
	if (size < 1024 * 1024) return `${Math.round(size / 1024)} kB`;
	return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
