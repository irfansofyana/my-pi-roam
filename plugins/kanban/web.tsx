// The Kanban plugin's web facet: the board kind's page entry and view, its recommendation on projects, and its texts.

import { Button } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	Recommended,
	type RequestFormProps,
	requestForm,
	thingPage,
	useMessages,
	ViewColumn2Icon,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { ThreadsSessionContext } from "../threads/contract.web.ts";
import { BOARD_READ, BoardRoute, BoardScreen } from "./board-view.tsx";
import { CardSessionContext } from "./card-session-context.tsx";
import { BoardKind, BoardView, Review } from "./contract.ts";
import { messages } from "./messages.ts";
import { kanbanPlugin } from "./plugin.ts";
import { BoardSettings, SETTINGS_READ } from "./settings.tsx";

export default defineFacet((_host, self) => {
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
	self.contribute(Recommended, [{ place: Project, kinds: [BoardKind] }]);
	requestForm(self, Review, ReviewForm);
	self.contribute(ThreadsSessionContext, [
		{ id: kanbanPlugin.id("card-context"), order: 10, component: CardSessionContext },
	]);
	self.contribute(Translations, messages.translations);
});

type ReviewProps = RequestFormProps<
	{ board: string; card: string; number: number; title: string; summary: string; tests: string },
	{ land: true } | { land: false; text: string }
>;

function ReviewForm({ input, canAnswer, pending, answer }: ReviewProps) {
	const { t } = useMessages(messages);
	const [text, setText] = useState<string | undefined>(undefined);
	const off = !canAnswer || pending;
	return (
		<div data-kanban-review-form="">
			<strong>{`#${input.number} ${input.title}`}</strong>
			<p>{input.summary}</p>
			{input.tests.trim() === "" ? null : <p>{`${t("reviewTests")}: ${input.tests}`}</p>}
			{text === undefined ? null : (
				<textarea
					aria-label={t("writeChanges")}
					onChange={(event) => setText(event.target.value)}
					rows={3}
					value={text}
				/>
			)}
			{text === undefined ? (
				<div>
					<Button disabled={off} hierarchy="primary" onClick={() => void answer({ land: true })}>
						{t("landIt")}
					</Button>
					<Button disabled={off} hierarchy="secondary" onClick={() => setText("")}>
						{t("requestChanges")}
					</Button>
				</div>
			) : (
				<div>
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
