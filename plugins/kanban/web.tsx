// The Kanban plugin's web facet: the board kind's page entry and view, its recommendation on projects, and its texts.

import { Button } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	appView,
	Recommended,
	type RequestFormProps,
	requestForm,
	thingPage,
	useLinks,
	useMessages,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { useState } from "react";
import { ThreadsSessionContext } from "../threads/contract.web.ts";
import styles from "./board.module.css";
import { BOARD_READ, BoardRoute, BoardScreen } from "./board-view.tsx";
import { CardSessionContext } from "./card-session-context.tsx";
import { BoardKind, BoardView, KanbanApp, Proposal, Review } from "./contract.ts";
import { KanbanTile } from "./home.tsx";
import { messages } from "./messages.ts";
import { kanbanPlugin } from "./plugin.ts";
import { ProposalForm } from "./proposal.tsx";
import { KANBAN_RAIL, KANBAN_RAIL_ROWS } from "./rail.tsx";
import { BoardSettings, SETTINGS_READ } from "./settings.tsx";
import { appRoute, KanbanAppPage } from "./todo.tsx";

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

type ReviewProps = RequestFormProps<
	{ board: string; card: string; number: number; title: string; summary: string; tests: string },
	{ land: true } | { land: false; text: string }
>;

function ReviewForm({ input, canAnswer, pending, answer, workspace }: ReviewProps) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const [text, setText] = useState<string | undefined>(undefined);
	const off = !canAnswer || pending;
	return (
		<div className={styles.reviewForm} data-kanban-review-form="">
			<strong>{`#${input.number} ${input.title}`}</strong>
			<p className={styles.description}>{input.summary}</p>
			{input.tests.trim() === "" ? null : <p className={styles.meta}>{`${t("reviewTests")}: ${input.tests}`}</p>}
			{text === undefined ? null : (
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
				href={links.href(
					{ kind: "thing", workspace, thing: input.board as never },
					{ kind: "view", view: BoardView, piece: ["card", input.card] },
				)}
			>
				{t("openCardLink")}
			</a>
			{text === undefined ? (
				<div className={styles.actions}>
					<Button disabled={off} hierarchy="primary" onClick={() => void answer({ land: true })}>
						{t("landIt")}
					</Button>
					<Button disabled={off} hierarchy="secondary" onClick={() => setText("")}>
						{t("requestChanges")}
					</Button>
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
