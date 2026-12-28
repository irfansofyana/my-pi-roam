// The LiteLLM plugin on the page: its owners' "This Pi → LiteLLM gateways" row and sheet, and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { PiSettings } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { litellmPlugin } from "./plugin.ts";
import { LitellmSettingsRow } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(PiSettings, [
		{ slot: "this-pi", part: litellmPlugin.id("gateways"), order: 21, component: LitellmSettingsRow },
	]);
});
