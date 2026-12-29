// The form of an agent's ask to keep a memory draft, or to change or delete a saved one (`MemoryDraft`), in the asking
// conversation's card and in the Inbox alike: the draft or change as the store has it now, Approve and Reject. Both go through the store's own Review, held as the
// person, so a refusal (a full budget) shows here and leaves the ask open. A draft settled elsewhere meanwhile, in the
// store's Settings, says so and offers Done, which records an approval only where the entry is there to see.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { Context, Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useAction, useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import { draftLine, type MemoryChange, type MemoryDraft, type MemoryEntry, MemoryKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { RejectOr } from "./reject-button.tsx";
import styles from "./settings.module.css";
import { ChangeWords, TYPE_LABELS } from "./settings.tsx";

type Props = RequestFormProps<Static<typeof MemoryDraft.input>, Static<typeof MemoryDraft.answer>>;

/** What the form reads of the store. */
const READ = ["entries", "pending", "changes"] as const;

/** What waits: a new entry, or a change to a saved one. */
type Waiting = { readonly draft: MemoryEntry } | { readonly change: MemoryChange };

/** The form: see the file's head. */
export function MemoryDraftForm(form: Props) {
	const { input, canAnswer, refreshing, mine } = form;
	const { t } = useMessages(messages);
	const answering = canAnswer || refreshing;
	const hold = useThing(MemoryKind, input.workspace, answering ? input.store : undefined, READ);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	// The draft leaves the store before the answer is sent: what was pressed stays drawn until then.
	const [acting, setActing] = useState<Waiting | undefined>(undefined);
	if (!answering) {
		if (form.status !== "resolved" || mine === null || mine === undefined) return null;
		return <Text data-memory-draft-outcome="">{t(mine.approved ? "draftApproved" : "draftRejected")}</Text>;
	}
	if (hold.kind === "loading") return null;
	const off = !canAnswer || form.pending || action.pending;
	const dismiss = (
		<Button data-memory-draft-dismiss="" disabled={off} hierarchy="tertiary" onClick={() => void form.decline()}>
			{t("dismiss")}
		</Button>
	);
	if (hold.kind === "failed") {
		return (
			<Frame form={form} buttons={dismiss}>
				<ErrorLine text={hold.error} />
			</Frame>
		);
	}
	if (hold.kind === "unavailable") {
		return (
			<Frame form={form} buttons={dismiss}>
				<Text>{t("draftUnavailable")}</Text>
			</Frame>
		);
	}
	const { entries, pending, changes } = hold.held.data;
	const curate = hold.held.can.curate;
	const draft = pending.find((entry) => entry.id === input.entry);
	const change = changes.find((one) => one.id === input.entry);
	const now: Waiting | undefined = draft !== undefined ? { draft } : change !== undefined ? { change } : undefined;
	// What was pressed goes first: a change leaves the list a moment before a refusal brings it back.
	const waiting = action.pending ? (acting ?? now) : (now ?? acting);
	if (waiting === undefined) {
		const approved = entries.some((entry) => entry.id === input.entry);
		return (
			<Frame
				form={form}
				buttons={
					<Button
						data-memory-draft-done=""
						disabled={off}
						onClick={() => void (approved ? form.answer({ approved }) : form.decline())}
					>
						{t("done")}
					</Button>
				}
			>
				<Text data-memory-draft-over="">{t(approved ? "draftAlready" : "draftGone")}</Text>
			</Frame>
		);
	}
	const settle = (approved: boolean, act: (ctx: Context) => Promise<unknown>) => {
		setActing(waiting);
		void action
			.run(async (ctx) => {
				await act(ctx);
				await form.answer({ approved });
			})
			.finally(() => setActing(undefined));
	};
	const removal = "change" in waiting && waiting.change.kind === "remove";
	// A change is to the text it was proposed on: with another there now, approving it would undo that one unseen.
	const stale =
		"change" in waiting &&
		!action.pending &&
		entries.find((entry) => entry.id === waiting.change.entry)?.text !== waiting.change.was;
	return (
		<Frame
			error={action.error}
			form={form}
			buttons={
				curate === undefined ? (
					dismiss
				) : (
					<RejectOr
						disabled={off}
						label={t(removal ? "keep" : "reject")}
						reject={(reason) =>
							settle(false, (ctx) =>
								curate.reject({ entry: input.entry, ...(reason === undefined ? {} : { reason }) }, ctx),
							)
						}
					>
						<Button
							data-memory-draft-approve=""
							disabled={off || stale}
							onClick={() => settle(true, (ctx) => curate.approve({ entry: input.entry }, ctx))}
						>
							{t(removal ? "remove" : "approve")}
						</Button>
					</RejectOr>
				)
			}
		>
			{"change" in waiting ? (
				<ChangeWords change={waiting.change} />
			) : (
				<DraftWords draft={waiting.draft} said={input.text} />
			)}
			{stale ? <Text data-memory-draft-stale="">{t("changedSince")}</Text> : null}
			{curate === undefined ? <Text>{t("draftNoReview")}</Text> : null}
		</Frame>
	);
}

/** A new entry in words; its text only where the card's own line, which `said` it, cut it or has an older one. */
function DraftWords({ draft, said }: { readonly draft: MemoryEntry; readonly said: string }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.words}>
			{draft.text === draftLine(said) ? null : (
				<span className={styles.text} data-memory-draft-text="">
					{draft.text}
				</span>
			)}
			<span className={styles.meta} data-memory-draft-target="">
				{t(draft.target === "user" ? "profileLabel" : "notesLabel")} · {t(TYPE_LABELS[draft.type])}
			</span>
		</div>
	);
}

/** What the form says, a refusal below it, and its buttons at the end. */
function Frame({
	form,
	error,
	buttons,
	children,
}: {
	readonly form: Props;
	readonly error?: string;
	readonly buttons: ReactNode;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<div data-memory-draft="" inert={form.refreshing || form.pending}>
			<Stack align="stretch" gap={form.compact ? "small" : "medium"}>
				{children}
				<ErrorLine text={error ?? (form.failed ? t("draftAnswerFailed") : undefined)} />
				<Stack align="end">
					<Stack align="center" direction="row" gap="small" wrap="wrap">
						{buttons}
					</Stack>
				</Stack>
			</Stack>
		</div>
	);
}
