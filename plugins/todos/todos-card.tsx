// The Todos card in the chat: a composer part (`below` slot, which knows the session and conversation) portals itself
// into the conversation's column just above the composer, between the transcript and its dock. It reads the session's
// todo list thing (`todos.list`, written by `update_todos`, followed live) and the conversation's run state from the
// session's agent thing, and draws a small resting panel like the pi-setup Todos extension's: a heading
// ("Todos · 2/5 completed", "· 1 blocked", "· agent idle", "· from earlier"), then at most three rows, prioritizing
// blocked steps, the step in progress (with its note as a "Progress:" line when it differs from its title) and the
// steps to come. Completed steps appear only in the count; an all-completed list folds to its heading. Clicking the
// heading collapses or opens the panel (kept per conversation in a page slot); a small × clears the list for someone
// who may write the thing.

import { idOf, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	CheckIcon,
	CloseSmallIcon,
	createPortal,
	ExpandLessIcon,
	ExpandMoreIcon,
	useAction,
	useComponent,
	useHeld,
	useMessages,
	usePageSlot,
	useThing,
	useThings,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComposerButtonProps, TranscriptColumn } from "@earendil-works/pi-roam/v1/web/transcript";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { TodoListKind, type TodoStatus, type TodoStep } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./todos.module.css";
import { isStaleList, lastInputAt, todoCounts } from "./todos.ts";
import { todosWeb } from "./web-plugin.ts";

/** What the card reads of the list thing: only its lists. */
const LISTS_READ = ["lists"] as const;

/** What the card reads of the conversation's feed: only its view, for the newest input's time. */
const VIEW_READ = ["view"] as const;

/** Whether the panel is collapsed, by conversation (kept across remounts and plugin reloads). */
const Collapsed = todosWeb.pageSlot<boolean>("collapsed", { initial: false });

type ConversationViewLike = Parameters<typeof lastInputAt>[0];

/** The resting panel's rows, its heading among them (as in the pi-setup Todos extension: at most four rows). */
const MAX_ROWS = 4;

type Row =
	| { readonly kind: "step"; readonly key: string; readonly step: TodoStep }
	| { readonly kind: "progress"; readonly key: string; readonly note: string };

/** The rows under the heading: blocked, then the step in progress (with its note), then the steps to come. */
export function restingRows(steps: readonly TodoStep[]): readonly Row[] {
	const rank: Record<TodoStatus, number> = { blocked: 0, in_progress: 1, pending: 2, completed: 3 };
	const sorted = steps
		.filter((step) => step.status !== "completed")
		.map((step, index) => ({ step, index }))
		.sort((a, b) => rank[a.step.status] - rank[b.step.status] || a.index - b.index)
		.map(({ step }) => step);
	const rows: Row[] = [];
	let shown = 0;
	for (const step of sorted) {
		if (rows.length >= MAX_ROWS - 1) break;
		rows.push({ kind: "step", key: `s:${shown}:${step.text}`, step });
		shown++;
		const note = step.note?.trim();
		if (
			shown === 1 &&
			step.status === "in_progress" &&
			note !== undefined &&
			note !== "" &&
			note.toLowerCase() !== step.text.toLowerCase() &&
			rows.length < MAX_ROWS - 1
		) {
			rows.push({ kind: "progress", key: `p:${step.text}`, note });
		}
	}
	return rows;
}

/** The panel's props: what the card draws, without reading any objects (also what a page test renders). */
export type TodosPanelProps = {
	readonly steps: readonly TodoStep[];
	readonly busy: boolean;
	readonly stale: boolean;
	readonly open: boolean;
	readonly onToggle?: (() => void) | undefined;
	readonly canClear?: boolean | undefined;
	readonly clearing?: boolean | undefined;
	readonly onClear?: (() => void) | undefined;
};

/** The small resting card itself: heading, rows, and the clear control. */
export function TodosPanel({ steps, busy, stale, open, onToggle, canClear, clearing, onClear }: TodosPanelProps) {
	const { t } = useMessages(messages);
	const bodyId = useId();
	const { completed, blocked, total, inProgress } = todoCounts(steps);
	const allCompleted = total > 0 && completed === total;
	const idle = inProgress && !busy;
	const rows = restingRows(steps);
	const expanded = rows.length > 0 && open;
	const headingText = [
		t("heading", completed, total),
		...(blocked > 0 ? [t("blockedCount", blocked)] : []),
		...(stale ? [t("fromEarlier")] : idle ? [t("agentIdle")] : []),
	].join(" · ");

	const statusLabel = (status: TodoStatus): string => {
		switch (status) {
			case "pending":
				return t("stepPending");
			case "in_progress":
				return t("stepInProgress");
			case "blocked":
				return t("stepBlocked");
			case "completed":
				return t("stepCompleted");
		}
	};

	const iconOf = (status: TodoStatus) => {
		switch (status) {
			case "completed":
				return <CheckIcon />;
			case "in_progress":
				return <span className={styles.spinner} />;
			case "blocked":
				return <WarningIcon />;
			case "pending":
				return <span className={styles.pendingDot} />;
		}
	};

	const headingIcon = allCompleted ? (
		<CheckIcon />
	) : blocked > 0 ? (
		<WarningIcon />
	) : inProgress && busy && !stale ? (
		<span className={styles.spinner} />
	) : (
		<span className={styles.pendingDot} />
	);

	const heading = (
		<>
			<span
				className={`${styles.headIcon} ${allCompleted ? styles.headIconDone : blocked > 0 ? styles.headIconBlocked : inProgress && busy && !stale ? styles.headIconActive : ""}`}
				aria-hidden
			>
				{headingIcon}
			</span>
			<span className={styles.heading}>{headingText}</span>
			{rows.length > 0 ? (
				<span className={styles.chevron} aria-hidden>
					{expanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
				</span>
			) : null}
		</>
	);

	return (
		<section className={styles.card} aria-label={t("cardLabel")} data-todos-card={allCompleted ? "done" : "active"}>
			<div className={styles.headRow}>
				{rows.length > 0 && onToggle !== undefined ? (
					<button
						type="button"
						className={styles.head}
						aria-controls={bodyId}
						aria-expanded={expanded}
						data-todos-toggle=""
						title={expanded ? t("hide") : t("show")}
						onClick={onToggle}
					>
						{heading}
					</button>
				) : (
					<div className={styles.head} data-todos-heading="">
						{heading}
					</div>
				)}
				{canClear === true && onClear !== undefined ? (
					<button
						type="button"
						className={styles.clear}
						aria-label={t("clearTodos")}
						disabled={clearing === true}
						title={t("clearTodos")}
						onClick={onClear}
					>
						<CloseSmallIcon />
					</button>
				) : null}
			</div>
			{expanded ? (
				<ol className={styles.list} data-todos-list="" id={bodyId}>
					{rows.map((row) =>
						row.kind === "progress" ? (
							<li className={styles.progress} data-todos-progress="" key={row.key}>
								<span className={styles.text} title={t("progress", row.note)}>
									{t("progress", row.note)}
								</span>
							</li>
						) : (
							<li
								className={`${styles.row} ${styles[row.step.status] ?? ""}`}
								data-todos-step={row.step.status}
								key={row.key}
							>
								<span className={styles.icon} role="img" aria-label={statusLabel(row.step.status)}>
									{iconOf(row.step.status)}
								</span>
								<span className={styles.text} title={row.step.text}>
									{row.step.text}
									{row.step.status === "blocked" && row.step.note !== undefined ? ` · ${row.step.note}` : ""}
								</span>
							</li>
						),
					)}
				</ol>
			) : null}
		</section>
	);
}

/** The conversation's Todos card (see the file's head). */
export function TodosCard({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const { t } = useMessages(messages);
	const agent = useSessionAgent(session, ["conversations"] as const);
	const feed = useHeld(AgentConversation, { session, conversation }, VIEW_READ);
	const view = feed.kind === "ready" ? (feed.held.data.view as ConversationViewLike) : undefined;
	const listed = useThings(session, { kind: TodoListKind, from: "here" });
	const row = listed.kind === "ready" ? listed.rows.find((each) => each.from === null) : undefined;
	const listId = row === undefined ? undefined : idOf(TodoListKind, row);
	const listHold = useThing(TodoListKind, session, listId, LISTS_READ);
	const action = useAction(listHold.kind === "ready" ? listHold.held : undefined);
	const writer = listHold.kind === "ready" ? listHold.held.can.write : undefined;
	const [collapsed, setCollapsed] = usePageSlot(Collapsed, `${session}/${conversation}`);
	const conversations = agent.kind === "ready" ? agent.held.data.conversations.rows : undefined;
	const info = conversations?.find((each) => each.conversation === conversation);
	const busy = info?.run.kind === "busy";
	const lists = listHold.kind === "ready" ? listHold.held.data.lists : undefined;
	const record = lists?.find((list) => list.conversation === conversation);
	// A list from before the newest input stays in sight, marked "from earlier", until `update_todos` replaces it.
	const stale = record !== undefined && isStaleList(record.updatedAt, lastInputAt(view));
	const steps = record?.steps ?? [];
	if (listed.kind === "loading" || (row !== undefined && listHold.kind === "loading")) return null;
	if (steps.length === 0) {
		if (!busy) return null;
		return (
			<section className={styles.working} aria-label={t("cardLabel")} data-todos-card="working">
				<span className={styles.spinner} role="img" aria-label={t("stepInProgress")} />
				<span>{t("working")}</span>
			</section>
		);
	}
	const clear =
		writer === undefined
			? undefined
			: () => void action.run((ctx) => writer.setTodos({ conversation, steps: [] }, ctx));
	return (
		<TodosPanel
			busy={busy}
			canClear={clear !== undefined}
			clearing={action.pending}
			onClear={clear}
			onToggle={() => setCollapsed(!collapsed)}
			open={!collapsed}
			stale={stale}
			steps={steps}
		/>
	);
}

/** The composer part: only inside a session's conversation, it hands the session and conversation to the portal. */
export function TodosSlot({ where }: ComposerButtonProps) {
	const session = where.session;
	const conversation = where.conversation;
	if (session === undefined || conversation === undefined) return null;
	return <TodosPortal conversation={conversation} key={`${session}/${conversation}`} session={session} />;
}

/**
 * Places the card in the conversation's column right after its transcript (above the dock and composer), where the
 * chat's rows end, so it stays in sight while the person reads the conversation. A marker in the composer's `below`
 * slot finds the transcript it belongs to; when the page has no transcript yet (or one appears later) the card stands
 * in the `below` slot itself until it does. One observer on the session's root keeps the host attached when the pane
 * or transcript is replaced; while the host is attached right after its transcript its callbacks return at once.
 */
function TodosPortal({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const Column = useComponent(TranscriptColumn);
	const marker = useRef<HTMLSpanElement>(null);
	const [target, setTarget] = useState<HTMLElement | undefined>(undefined);
	const [fallback, setFallback] = useState(false);

	useLayoutEffect(() => {
		const node = marker.current;
		if (node === null) return;
		let host: HTMLElement | undefined;
		const sync = () => {
			if (host?.isConnected && host.previousElementSibling?.matches("section[data-transcript]") === true) {
				return;
			}
			const transcript = findTranscript(node);
			if (transcript === undefined) {
				host?.remove();
				setFallback(true);
				return;
			}
			host ??= document.createElement("div");
			host.dataset.todosHost = "";
			if (host.parentElement !== transcript.parentElement || host.previousElementSibling !== transcript) {
				transcript.insertAdjacentElement("afterend", host);
			}
			setTarget(host);
			setFallback(false);
		};
		sync();
		const root = node.closest("[data-coding-session], [data-transcript-session]") ?? document.body;
		const observer = new MutationObserver(sync);
		observer.observe(root, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			host?.remove();
			setTarget(undefined);
		};
	}, []);

	const card =
		Column === undefined ? (
			<TodosCard conversation={conversation} session={session} />
		) : (
			<Column>
				<TodosCard conversation={conversation} session={session} />
			</Column>
		);
	return (
		<>
			<span ref={marker} data-todos-marker="" hidden />
			{target !== undefined ? (
				createPortal(card, target)
			) : fallback ? (
				<div className={styles.fallback} data-todos-fallback="">
					{card}
				</div>
			) : null}
		</>
	);
}

/** The transcript section of the conversation this node stands in: the last `[data-transcript]` before it. */
function findTranscript(node: HTMLElement): HTMLElement | undefined {
	let container: HTMLElement | null = node.parentElement;
	for (let depth = 0; depth < 16 && container !== null && container !== document.documentElement; depth++) {
		const sections = Array.from(container.querySelectorAll<HTMLElement>("section[data-transcript]"));
		const before = sections.filter(
			(section) => (section.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
		);
		if (before.length > 0) return before.at(-1);
		container = container.parentElement;
	}
	return undefined;
}
