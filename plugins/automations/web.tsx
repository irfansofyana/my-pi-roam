// The automations plugin on the page: the listed Automations app, the automation kind's make form and detail view,
// the agent tools kind's switches in Settings, the approval request's form and texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, CalendarMonthIcon, requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { AUTOMATION_READ, AutomationMake, AutomationScreen } from "./automation-view.tsx";
import {
	AUTOMATION_SWITCHES,
	AutomationKind,
	AutomationsApp,
	AutomationToolsKind,
	AutomationView,
	ToolApproval,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { AutomationsPage } from "./page.tsx";
import { AUTOMATIONS_RAIL } from "./rail.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, AutomationKind, {
		title: messages.message("kindTitle"),
		icon: CalendarMonthIcon,
		make: { component: AutomationMake },
		views: [
			{
				id: AutomationView,
				title: messages.message("kindTitle"),
				area: "main",
				component: AutomationScreen,
				read: AUTOMATION_READ,
			},
		],
	});
	appView(self, {
		id: AutomationsApp,
		title: messages.message("app"),
		icon: CalendarMonthIcon,
		component: AutomationsPage,
	});
	self.contribute(CodingRailSections, AUTOMATIONS_RAIL);
	requestForm(self, ToolApproval);
	switchesPage(self, AutomationToolsKind, {
		title: messages.message("toolsTitle"),
		icon: CalendarMonthIcon,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: AUTOMATION_SWITCHES,
		labels: {
			list: { label: messages.message("toolList") },
			read: { label: messages.message("toolRead") },
			make: { label: messages.message("toolMake") },
			change: { label: messages.message("toolChange") },
			switch: { label: messages.message("toolSwitch") },
			run: { label: messages.message("toolRun") },
			runs: { label: messages.message("toolRuns") },
			times: { label: messages.message("toolTimes") },
		},
	});
	self.contribute(Translations, messages.translations);
});
