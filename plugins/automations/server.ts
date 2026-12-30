// The automations plugin's server facet: store, kinds, switches, request types, the live reader list, scheduler,
// webhook route and worker run reports.

import { allow, constant, defineFacet, deny } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveSelections } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { serveAutomation, serveRequests, serveSwitches } from "./automation.ts";
import { AUTOMATION_SWITCHES, AutomationToolsKind, WakeableSessions } from "./contract.ts";
import { serveHooks } from "./hook-route.ts";
import { serveMine } from "./mine.ts";
import { RunReports } from "./own.ts";
import { automationsPlugin } from "./plugin.ts";
import { serveRunner } from "./runner.ts";
import { AutomationStore, serveStore } from "./store.ts";

const AutomationSwitches = automationsPlugin.thingValue(
	AutomationToolsKind,
	"switches",
	switchesValue(AUTOMATION_SWITCHES),
);

export default defineFacet((host, self) => {
	serveToolSwitches(host, AutomationToolsKind, AUTOMATION_SWITCHES, AutomationSwitches);
	serveStore(host);
	serveAutomation(host);
	serveSwitches(host);
	serveRequests(self);
	serveMine(host);
	serveSelections(host, [WakeableSessions]);
	serveRunner(host);
	serveHooks(host);
	host.serve(
		RunReports,
		(_params, _principal, _admitted, localSelf) => {
			const store = localSelf.get(AutomationStore, {});
			return {
				ended: async ({ automation, run, said }, ctx) => {
					await store.settle(
						{
							automation,
							run,
							status: said.status,
							reason: said.reason,
							error: said.error,
							summary: said.summary,
							endedAt: said.endedAt,
						},
						ctx,
					);
					return null;
				},
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("automations: a session's own worker reports"),
				),
		},
	);
});
