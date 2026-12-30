// The form of an agent's proposed cards, in the asking conversation's card and in the Inbox alike: every card ticked,
// the person unticks what they don't want, and Create makes the rest on the board with their own rights. The board makes
// them once per proposal, so pressing again after a lost answer makes nothing twice.

import { Button } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type RequestFormProps,
	useAction,
	useLinks,
	useMessages,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./board.module.css";
import { BoardKind, BoardView, type Proposal } from "./contract.ts";
import { messages } from "./messages.ts";

type Props = RequestFormProps<Static<typeof Proposal.input>, Static<typeof Proposal.answer>>;

/** The form: see the file's head. */
export function ProposalForm(form: Props) {
	const { input, request, workspace, canAnswer, refreshing, pending, mine, status } = form;
	const { t } = useMessages(messages);
	const links = useLinks();
	const answering = canAnswer || refreshing;
	const hold = useThing(BoardKind, workspace, answering ? input.board : undefined, []);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	/** The cards unticked, by their place. */
	const [left, setLeft] = useState<readonly number[]>([]);
	const board = (
		<a
			className={styles.meta}
			href={links.href({ kind: "thing", workspace, thing: input.board }, { kind: "view", view: BoardView })}
		>
			{t("openBoardLink")}
		</a>
	);
	if (!answering) {
		if (status === "open") return null;
		return (
			<div className={styles.reviewForm} data-kanban-proposal-outcome="">
				<span>{mine ? t("proposalMade", mine.made) : t("proposalSkipped")}</span>
				{board}
			</div>
		);
	}
	const accept = hold.kind === "ready" ? hold.held.can.write?.accept : undefined;
	const kept = input.cards.filter((_, at) => !left.includes(at));
	const off = !canAnswer || pending || action.pending;
	const create = async () => {
		if (accept === undefined) return;
		const done = await action.run((ctx) => accept({ request, cards: kept }, ctx));
		if (done.kind === "done") await form.answer({ made: done.value.length });
	};
	return (
		<div className={styles.reviewForm} data-kanban-proposal="">
			<ul className={styles.proposed}>
				{input.cards.map((card, at) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: two proposed cards may have the same title; the list never changes.
					<li key={at}>
						<label className={styles.proposedCard}>
							<input
								checked={!left.includes(at)}
								disabled={off}
								onChange={() =>
									setLeft((now) => (now.includes(at) ? now.filter((each) => each !== at) : [...now, at]))
								}
								type="checkbox"
							/>
							<span className={styles.proposedWords}>
								<strong>{card.title}</strong>
								{card.description === undefined ? null : (
									<span className={styles.description}>{card.description}</span>
								)}
								{card.labels === undefined || card.labels.length === 0 ? null : (
									<span className={styles.meta}>{card.labels.join(" · ")}</span>
								)}
							</span>
						</label>
					</li>
				))}
			</ul>
			{board}
			{hold.kind !== "loading" && accept === undefined ? (
				<p className={styles.meta}>{t("proposalNoWrite")}</p>
			) : null}
			<div className={styles.actions}>
				<Button
					data-kanban-proposal-create=""
					disabled={off || accept === undefined || kept.length === 0}
					hierarchy="primary"
					onClick={() => void create()}
					pending={pending || action.pending}
				>
					{t("proposalMake", kept.length)}
				</Button>
				<Button
					data-kanban-proposal-none=""
					disabled={off}
					hierarchy="tertiary"
					onClick={() => void form.decline()}
				>
					{t("proposalNone")}
				</Button>
			</div>
			<ErrorLine text={action.error} />
		</div>
	);
}
