// The Todos card in the chat: a composer part (`below` slot, which knows the session and conversation) portals itself
// into the conversation's dock, right above the composer. It reads the session's
// todo list thing (`todos.list`, written by `update_todos`, followed live) and the conversation's run state from the
// session's agent thing, and draws a small resting panel like the pi-setup Todos extension's: a heading
// ("Todos · 2/5 completed", "· 1 blocked", "· agent idle", "· from earlier"), then every step in the list's own
// order in a scrollable body (completed ones with a check, the step in progress with a loading circle and its note as
// a "Progress:" line when it differs from its title, blocked ones with a warning and note, pending ones with a hollow
// circle). The list scrolls within the card, so a long list stays small and every step (the old ones and the last
// one) can be reached; it opens at the step that matters now (`focusRow`) and goes with it. An all-completed list starts folded to its heading; clicking the heading collapses or opens
// the panel (kept per conversation in a page slot). A small × clears the list for someone who may write the thing.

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
	useHeld,
	useMessages,
	usePageSlot,
	useThing,
	useThings,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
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

/** Whether the panel is open, by conversation (`null`: the default — open while unfinished, folded when all done).
 * Kept across remounts and plugin reloads. */
const OpenChoice = todosWeb.pageSlot<boolean | null>("open", { initial: null });

type ConversationViewLike = Parameters<typeof lastInputAt>[0];

/** One row under the heading: a step, or the Progress note of the step in progress (when it differs from its title). */
type Row =
	| { readonly kind: "step"; readonly key: string; readonly step: TodoStep }
	| { readonly kind: "progress"; readonly key: string; readonly note: string };

/** Every step in the list's order (completed too; the list scrolls), with an in-progress step's Progress note. */
export function panelRows(steps: readonly TodoStep[]): readonly Row[] {
	const rows: Row[] = [];
	steps.forEach((step, index) => {
		rows.push({ kind: "step", key: `s:${index}:${step.text}`, step });
		const note = step.note?.trim();
		if (
			step.status === "in_progress" &&
			note !== undefined &&
			note !== "" &&
			note.toLowerCase() !== step.text.toLowerCase()
		) {
			rows.push({ kind: "progress", key: `p:${index}:${step.text}`, note });
		}
	});
	return rows;
}

/** Where the row to have in sight is (-1: none): the first blocked step, else the one in progress, else the first still to do. */
export function focusRow(rows: readonly Row[]): number {
	const first = (status: TodoStatus) => rows.findIndex((row) => row.kind === "step" && row.step.status === status);
	return [first("blocked"), first("in_progress"), first("pending")].find((at) => at >= 0) ?? -1;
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
	const rows = panelRows(steps);
	const expanded = rows.length > 0 && open;
	const focus = focusRow(rows);
	const working = rows.findIndex((row) => row.kind === "step" && row.step.status === "in_progress");
	const list = useRef<HTMLOListElement>(null);
	// Only when another step matters, or the list opens: where a person scrolled to stays otherwise. The list alone
	// scrolls: `scrollIntoView` would move the page too.
	useLayoutEffect(() => {
		const body = list.current;
		const row = expanded ? body?.children[focus] : undefined;
		if (body === null || row === undefined) return;
		// From the step in progress when the blocked one below it still fits, so both are in sight.
		const above = working >= 0 && working < focus ? body.children[working] : undefined;
		const fits =
			above !== undefined &&
			row.getBoundingClientRect().bottom - above.getBoundingClientRect().top <= body.clientHeight;
		const top = fits ? above : row;
		body.scrollTop += top.getBoundingClientRect().top - body.getBoundingClientRect().top;
	}, [focus, working, expanded]);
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
				<ol className={styles.list} data-todos-list="" id={bodyId} ref={list}>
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
	const [chosen, setChosen] = usePageSlot(OpenChoice, `${session}/${conversation}`);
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
	const allCompleted = steps.every((step) => step.status === "completed");
	const open = chosen ?? !allCompleted;
	return (
		<TodosPanel
			busy={busy}
			canClear={clear !== undefined}
			clearing={action.pending}
			onClear={clear}
			onToggle={() => setChosen(!open)}
			open={open}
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
 * Places the card in the conversation's dock, as its first row above the message box. What Pi Roam floats over the
 * transcript's lower edge (Invite, the subagents' bar) stands right above the dock, so it stands above the card and
 * never on it. A marker in the composer's `below` slot finds the dock it is in; where there is none, the card stands in
 * that slot.
 */
function TodosPortal({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const marker = useRef<HTMLSpanElement>(null);
	const [target, setTarget] = useState<HTMLElement | null | undefined>(undefined);

	useLayoutEffect(() => {
		const dock = marker.current?.closest("[data-main-foot]") ?? null;
		if (dock === null) {
			setTarget(null);
			return;
		}
		const host = document.createElement("div");
		host.className = styles.host ?? "";
		host.dataset.todosHost = "";
		dock.prepend(host);
		setTarget(host);
		return () => host.remove();
	}, []);

	const card = <TodosCard conversation={conversation} session={session} />;
	return (
		<>
			<span ref={marker} data-todos-marker="" hidden />
			{target === undefined ? null : target === null ? (
				<div className={styles.fallback} data-todos-fallback="">
					{card}
				</div>
			) : (
				createPortal(card, target)
			)}
		</>
	);
}
