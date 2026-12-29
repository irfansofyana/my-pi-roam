// The memory plugin's web facet: the memory store's Settings and the memory tools kind's Settings and make form,
// and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { MemoryIcon, requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { MemoryDraft, MemoryKind, MemoryToolsKind } from "./contract.ts";
import { MemoryDraftForm } from "./draft-form.tsx";
import { messages } from "./messages.ts";
import {
	MEMORY_SETTINGS_READ,
	MemorySettings,
	MemoryToolsMake,
	MemoryToolsSettings,
	TOOLS_SETTINGS_READ,
} from "./settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, MemoryKind, {
		title: messages.message("kindTitle"),
		icon: MemoryIcon,
		configuration: true,
		views: [],
		settings: { component: MemorySettings, read: MEMORY_SETTINGS_READ },
	});
	thingPage(self, MemoryToolsKind, {
		title: messages.message("toolsTitle"),
		icon: MemoryIcon,
		configuration: true,
		views: [],
		make: { component: MemoryToolsMake },
		settings: { component: MemoryToolsSettings, read: TOOLS_SETTINGS_READ },
		hiddenLine: messages.message("toolsHidden"),
	});
	requestForm(self, MemoryDraft, MemoryDraftForm);
	self.contribute(Translations, messages.translations);
});
