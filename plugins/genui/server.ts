// The GenUI plugin on the server: the form's request type, and the tools' switches. It keeps nothing of its own: a form
// and its answer are Pi Roam's request, a chart is its call in the transcript.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { Form, GENUI_SWITCHES, GenuiToolsKind } from "./contract.ts";
import { genuiPlugin } from "./plugin.ts";

/** The tools kind's switches: the tools off. */
const Switches = genuiPlugin.thingValue(GenuiToolsKind, "switches", switchesValue(GENUI_SWITCHES));

export default defineFacet((host, self) => {
	serveToolSwitches(host, GenuiToolsKind, GENUI_SWITCHES, Switches);
	serveRequestTypes(self, [Form]);
});
