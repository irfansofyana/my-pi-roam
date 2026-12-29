// The head of a session: its chat has the name of the session, not "Chat". So the head always says what a person sees,
// also while the list is collapsed. Then the bar of the window does not say it a second time.

import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useNarrowViewport, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type CodingScreenTitleProps, useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { PaneTab, type PaneTabProps } from "@earendil-works/pi-roam/v1/web/layout";
import type { ComponentType } from "react";
import { wrap } from "./built-in.ts";

const INFO = ["info"] as const;

/** The name of the session at the address of the page, if there is one. */
function useSessionName(): string | undefined {
	const route = useRoute();
	const target = route.kind === "target" || route.kind === "at" ? route.target : undefined;
	const hold = useWorkspace(target?.kind === "workspace" ? target.workspace : undefined, INFO);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	return info?.kind === SessionWorkspace.name ? info.name : undefined;
}

export const sessionTab = wrap(PaneTab, (BuiltIn: ComponentType<PaneTabProps>) => {
	function Chat(props: PaneTabProps) {
		const name = useSessionName();
		return <BuiltIn {...props} tab={{ ...props.tab, title: name ?? props.tab.title }} />;
	}
	return function Tab(props: PaneTabProps) {
		const chat = useSessionTabs()?.views.some(({ pane, kind }) => pane === props.tab.pane && kind === "transcript");
		return chat === true ? <Chat {...props} /> : <BuiltIn {...props} />;
	};
});

/** The title in the bar of the window. A phone has no head of its own, so there the bar says the session. */
export function ScreenTitle({ shows, BuiltIn }: CodingScreenTitleProps) {
	const phone = useNarrowViewport();
	return shows.kind === "session" && !phone ? null : <BuiltIn shows={shows} />;
}
