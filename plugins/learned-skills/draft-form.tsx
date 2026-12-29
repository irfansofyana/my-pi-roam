// The form of an agent's ask to keep a skill draft (`SkillDraft`), in the asking conversation's card and in the Inbox
// alike: the draft's instructions as the store has them now, Approve and Reject. Both go through the store's own Review,
// held as the person, so a refusal (a full index) shows here and leaves the ask open. A draft settled elsewhere
// meanwhile, in the store's Settings, says so and offers Done, which records an approval only where the skill is there
// to see (an approved revision takes its skill's id, so it can't be told from a rejected one).

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { Context, Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useAction, useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import { type Skill, type SkillDraft, SkillsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./settings.module.css";

type Props = RequestFormProps<Static<typeof SkillDraft.input>, Static<typeof SkillDraft.answer>>;

/** What the form reads of the store. */
const READ = ["active", "pending"] as const;

/** The form: see the file's head. */
export function SkillDraftForm(form: Props) {
	const { input, canAnswer, refreshing, mine } = form;
	const { t } = useMessages(messages);
	const answering = canAnswer || refreshing;
	const hold = useThing(SkillsKind, input.workspace, answering ? input.store : undefined, READ);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	// The draft leaves the store before the answer is sent: what was pressed stays drawn until then.
	const [acting, setActing] = useState<Skill | undefined>(undefined);
	if (!answering) {
		if (form.status !== "resolved" || mine === null || mine === undefined) return null;
		return <Text data-skill-draft-outcome="">{t(mine.approved ? "draftApproved" : "draftRejected")}</Text>;
	}
	if (hold.kind === "loading") return null;
	const off = !canAnswer || form.pending || action.pending;
	const dismiss = (
		<Button data-skill-draft-dismiss="" disabled={off} hierarchy="tertiary" onClick={() => void form.decline()}>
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
	const { active, pending } = hold.held.data;
	const curate = hold.held.can.curate;
	const draft = pending.find((skill) => skill.id === input.skill) ?? acting;
	if (draft === undefined) {
		const approved = active.some((skill) => skill.id === input.skill);
		return (
			<Frame
				form={form}
				buttons={
					<Button
						data-skill-draft-done=""
						disabled={off}
						onClick={() => void (approved ? form.answer({ approved }) : form.decline())}
					>
						{t("done")}
					</Button>
				}
			>
				<Text data-skill-draft-over="">{t(approved ? "draftAlready" : "draftGone")}</Text>
			</Frame>
		);
	}
	const settle = (approved: boolean, act: (ctx: Context) => Promise<unknown>) => {
		setActing(draft);
		void action
			.run(async (ctx) => {
				await act(ctx);
				await form.answer({ approved });
			})
			.finally(() => setActing(undefined));
	};
	return (
		<Frame
			error={action.error}
			form={form}
			buttons={
				curate === undefined ? (
					dismiss
				) : (
					<>
						<Button
							data-skill-draft-reject=""
							disabled={off}
							hierarchy="tertiary"
							onClick={() => settle(false, (ctx) => curate.reject({ skill: draft.id }, ctx))}
						>
							{t("reject")}
						</Button>
						<Button
							data-skill-draft-approve=""
							disabled={off}
							onClick={() => settle(true, (ctx) => curate.approve({ skill: draft.id }, ctx))}
						>
							{t("approve")}
						</Button>
					</>
				)
			}
		>
			{input.revision ? <Text data-skill-draft-revision="">{t("revision")}</Text> : null}
			<pre className={styles.body} data-skill-draft-body="">
				{draft.body}
			</pre>
			{curate === undefined ? <Text>{t("draftNoReview")}</Text> : null}
		</Frame>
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
		<div data-skill-draft="" inert={form.refreshing || form.pending}>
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
