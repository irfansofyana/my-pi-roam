// The Kanban plugin's web facet: the board kind's page entry and view, its recommendation on projects, and its texts.

import { Button } from "@earendil-works/elanor-react";
import { defineFacet, type Static, Translations } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	appView,
	Recommended,
	type RequestFormProps,
	requestForm,
	thingPage,
	useLinks,
	useMessages,
	useThing,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { useContext, useState } from "react";
import { ThreadsSessionContext } from "../threads/contract.web.ts";
import { appRoute, KanbanAppPage } from "./app.tsx";
import styles from "./board.module.css";
import { BOARD_READ, BoardRoute, BoardScreen } from "./board-view.tsx";
import { CardSessionContext } from "./card-session-context.tsx";
import { BoardKind, BoardView, KanbanApp, Proposal, Review } from "./contract.ts";
import { KanbanTile } from "./home.tsx";
import { LandingField, useLandingChoice } from "./land-choice.tsx";
import { cardInCoding } from "./links.ts";
import { messages } from "./messages.ts";
import { kanbanPlugin } from "./plugin.ts";
import { ProposalForm } from "./proposal.tsx";
import { KANBAN_RAIL, KANBAN_RAIL_ROWS } from "./rail.tsx";
import { LandOnly } from "./review.tsx";
import { stageOf } from "./rules.ts";
import { BoardSettings, SETTINGS_READ } from "./settings.tsx";

export default defineFacet((_host, self) => {
	// The app: every board the person can reach, with what needs them, on a page of its own.
	appView(self, {
		id: KanbanApp,
		title: messages.message("todo"),
		icon: ViewColumn2Icon,
		component: KanbanAppPage,
		route: appRoute,
	});
	thingPage(self, BoardKind, {
		title: messages.message("kindTitle"),
		icon: ViewColumn2Icon,
		views: [
			{
				id: BoardView,
				title: messages.message("view"),
				area: "main",
				component: BoardScreen,
				read: BOARD_READ,
				route: BoardRoute,
			},
		],
		settings: { component: BoardSettings, read: SETTINGS_READ },
	});
	// A project offers a board among its first things in "+ New".
	self.contribute(CodingRailSections, KANBAN_RAIL);
	self.contribute(CodingRailRows, KANBAN_RAIL_ROWS);
	// Home's tile beside Coding: the app one press from the Pi's front page.
	homePart(self, { slot: "tile", part: kanbanPlugin.id("app"), component: KanbanTile });
	self.contribute(Recommended, [{ place: Project, kinds: [BoardKind] }]);
	requestForm(self, Review, ReviewForm);
	requestForm(self, Proposal, ProposalForm);
	self.contribute(ThreadsSessionContext, [
		{ id: kanbanPlugin.id("card-context"), order: 10, component: CardSessionContext },
	]);
	self.contribute(Translations, messages.translations);
});

type ReviewProps = RequestFormProps<Static<typeof Review.input>, Static<typeof Review.answer>>;

function ReviewForm({ input, canAnswer, pending, answer, workspace }: ReviewProps) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const [text, setText] = useState<string | undefined>(undefined);
	const off = !canAnswer || pending;
	const landOnly = useContext(LandOnly);
	const landing = useLandingChoice(workspace, input.board);
	const board = useThing(BoardKind, workspace, input.board, ["statuses", "cards"]);
	const { statuses, cards } = board.kind === "ready" ? board.held.data : { statuses: [], cards: [] };
	const card = cards.find((each) => each.id === input.card);
	// A card moved, archived or sent back by a comment asks nothing any more, though the Inbox still holds its request.
	const over = canAnswer && card !== undefined && (card.archived || stageOf(statuses, card.status) !== "review");
	return (
		<div className={styles.reviewForm} data-kanban-review-form="">
			<strong>{`#${input.number} ${input.title}`}</strong>
			<p className={styles.description}>{input.summary}</p>
			{input.tests.trim() === "" ? null : <p className={styles.meta}>{`${t("reviewTests")}: ${input.tests}`}</p>}
			{text === undefined || over ? null : (
				<textarea
					aria-label={t("writeChanges")}
					className={styles.captureField}
					onChange={(event) => setText(event.target.value)}
					placeholder={t("writeChanges")}
					rows={3}
					value={text}
				/>
			)}
			<a
				className={styles.meta}
				href={links.href({ kind: "thing", workspace, thing: input.board }, cardInCoding(input.card))}
			>
				{t("openCardLink")}
			</a>
			{over ? (
				<p className={styles.meta} data-kanban-review-over="">
					{t("reviewOver")}
				</p>
			) : text === undefined ? (
				<div className={styles.landRow}>
					<LandingField choice={landing} disabled={off} />
					<Button
						data-kanban-review-land=""
						disabled={off}
						hierarchy="primary"
						onClick={() =>
							void answer({
								land: true,
								...(landing.publish === undefined ? {} : { publish: landing.publish }),
							})
						}
					>
						{landing.publish === "pr" ? t("landOpensPr") : t("landIt")}
					</Button>
					{landOnly ? null : (
						<Button disabled={off} hierarchy="secondary" onClick={() => setText("")}>
							{t("requestChanges")}
						</Button>
					)}
				</div>
			) : (
				<div className={styles.actions}>
					<Button
						disabled={off || text.trim() === ""}
						hierarchy="primary"
						onClick={() => void answer({ land: false, text: text.trim() })}
					>
						{t("sendChanges")}
					</Button>
					<Button hierarchy="tertiary" onClick={() => setText(undefined)}>
						{t("cancel")}
					</Button>
				</div>
			)}
		</div>
	);
}
