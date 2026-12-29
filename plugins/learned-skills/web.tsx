// The learned skills plugin's web facet: the skills store's Settings, the tools kind's Settings and make form, the
// `/learn` suggestion in the composer, and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { MenuBookIcon, requestForm, thingPage, useMessages } from "@earendil-works/pi-roam/v1/web";
import { composerPart, type TextSourceProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { SkillDraft, SkillsKind, SkillToolsKind } from "./contract.ts";
import { SkillDraftForm } from "./draft-form.tsx";
import { messages } from "./messages.ts";
import { learnedSkillsPlugin } from "./plugin.ts";
import {
	SKILLS_SETTINGS_READ,
	SkillsSettings,
	SkillToolsMake,
	SkillToolsSettings,
	TOOLS_SETTINGS_READ,
} from "./settings.tsx";

/** The `/learn` item: offered at the very start of a message; a pick inserts `/learn ` as plain text. */
function LearnSource({ query, report }: TextSourceProps) {
	const { t } = useMessages(messages);
	const hint = t("learnHint");
	useEffect(() => {
		const score = rankLabel(query, "learn");
		const items = score > 0 ? [{ key: "learn", label: "learn", hint, score, insert: "/learn " }] : [];
		report({ query, items, done: true });
	}, [query, report, hint]);
	return null;
}

export default defineFacet((_host, self) => {
	thingPage(self, SkillsKind, {
		title: messages.message("kindTitle"),
		icon: MenuBookIcon,
		configuration: true,
		views: [],
		settings: { component: SkillsSettings, read: SKILLS_SETTINGS_READ },
	});
	thingPage(self, SkillToolsKind, {
		title: messages.message("toolsTitle"),
		icon: MenuBookIcon,
		configuration: true,
		views: [],
		make: { component: SkillToolsMake },
		settings: { component: SkillToolsSettings, read: TOOLS_SETTINGS_READ },
		hiddenLine: messages.message("toolsHidden"),
	});
	requestForm(self, SkillDraft, SkillDraftForm);
	composerPart(self, {
		slot: "suggestions",
		part: learnedSkillsPlugin.id("learn"),
		trigger: { character: "/", position: "start" },
		completes: { kind: "text", title: messages.message("learnSuggestions"), source: LearnSource },
	});
	self.contribute(Translations, messages.translations);
});
