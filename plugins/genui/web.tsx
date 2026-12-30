// The GenUI plugin's web facet: the form of an agent's `ask_form`, the two tools' cards in the transcript, and the
// tools kind's page under Agent tools (its switches in Settings). Its texts, translated.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, MonitoringIcon, requestForm } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { type ToolCard, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { CHART_CARD } from "./chart-card.tsx";
import { CHART_TOOL, FORM_TOOL, Form, GENUI_SWITCHES, GenuiToolsKind } from "./contract.ts";
import { AgentForm } from "./form.tsx";
import { messages } from "./messages.ts";

/** The `ask_form` call's words; the form itself is its request's card, right under the call. */
const FORM_CARD: ToolCard = {
	describe: () => ({ kind: "tool", verb: messages.message("cardAsked") }),
	running: () => ({ kind: "tool", verb: messages.message("cardAsking") }),
	summary: (count, place) => ({
		message: messages.message(place === "first" ? "cardAskedFirst" : "cardAskedLater", count),
		count,
	}),
	hasResult: () => false,
};

export default defineFacet((_host, self) => {
	requestForm(self, Form, AgentForm);
	toolCard(self, FORM_TOOL, FORM_CARD);
	toolCard(self, CHART_TOOL, CHART_CARD);
	switchesPage(self, GenuiToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: MonitoringIcon,
		switches: GENUI_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			ask_form: { label: messages.message("toolForm"), line: messages.message("toolFormLine") },
			show_chart: { label: messages.message("toolChart"), line: messages.message("toolChartLine") },
		},
	});
	self.contribute(Translations, messages.translations);
});
