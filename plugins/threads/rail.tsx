// The coding app's rail with two tabs: Threads (the triage sidebar, `threads.tsx`) and Projects (every section the
// coding app and other plugins contribute). Replacing `RailView` replaces its "+ New" too, so that is drawn here.

import { Button, Heading, Stack, Tabs, Tooltip } from "@earendil-works/elanor-react";
import { oneOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	AddThing,
	useLinks,
	useMessages,
	useMessageText,
	usePageSlot,
	useSelection,
} from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection, RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { CommandMenuButton } from "@earendil-works/pi-roam/v1/web/commands";
import { useCallback, useMemo, useRef, useState } from "react";
import { MadeSessions } from "./contract.ts";
import { useMarksForMenus } from "./marks-held.ts";
import { messages } from "./messages.ts";
import { RailActivity } from "./project-activity.tsx";
import { PLACES_SECTION, Recents, withoutChats } from "./recents.tsx";
import { RAIL_SCREEN } from "./screen.ts";
import { SnoozeHost } from "./snooze-sheet.tsx";
import styles from "./threads.module.css";
import { Threads } from "./threads.tsx";
import { useWaiting } from "./use-waiting.ts";
import { threadsWeb } from "./web-plugin.ts";

/** The coding app's own Pinned section, by name: its declaration is the coding plugin's. */
const PINNED_SECTION = "pi.coding.pinned-section";

const VIEWS = ["threads", "projects"] as const;
type View = (typeof VIEWS)[number];

/** The tab the person chose on this device. */
const Shown = threadsWeb.pageSlot("view", {
	initial: "threads" as View,
	stored: { version: 1, schema: oneOf(...VIEWS) },
});

/** The coding app's rail: New, the Threads and Projects tabs, and the shown tab's content. */
export function ThreadsRail({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const [view, setView] = usePageSlot(Shown);
	const { root, sections } = model;
	useMarksForMenus();
	const waiting = useWaiting();
	const { state } = model;
	const activity = useMemo(() => ({ state, waiting }), [state, waiting]);
	// The base coding app's Search section is drawn as the field above the tabs instead (below), not as a row here.
	const header = sections.filter((section) => section.slot === "header" && section.part !== "pi.coding.search");
	const body = sections.filter((section) => section.slot === "body");
	const tree = useMemo(() => withoutChats(model), [model]);
	return (
		<nav aria-label={t("rail")} className={styles.rail} data-threads-rail={root}>
			<div className={styles.actions}>
				<NewSession model={model} />
				{header.map((section) => (
					<HeaderAction key={section.part} model={model} root={root} section={section} />
				))}
			</div>
			<RailSearch />
			<Tabs.Root value={view} onValueChange={(next) => setView(next === "projects" ? "projects" : "threads")}>
				<div className={styles.tabRow}>
					<Tabs.List aria-label={t("views")} className={styles.tabs}>
						<Tabs.Tab value="threads">{t("threads")}</Tabs.Tab>
						<Tabs.Tab value="projects">{t("projects")}</Tabs.Tab>
						<Tabs.Indicator className={styles.tabIndicator} />
					</Tabs.List>
				</div>
				<Tabs.Panel value="threads" className={styles.panel}>
					<Threads model={model} waiting={waiting} />
					<PinsForMenus model={model} sections={body} />
				</Tabs.Panel>
				<Tabs.Panel value="projects" className={styles.panel} data-threads-tree="">
					<RailActivity value={activity}>
						<Stack align="stretch" gap="small">
							{body.map((section) => {
								const places = section.part === PLACES_SECTION;
								return (
									<section className={styles.section} data-coding-section={section.part} key={section.part}>
										{places ? <Recents model={model} /> : null}
										<SectionTitle section={section} />
										<Section model={places ? tree : model} root={root} section={section} />
									</section>
								);
							})}
						</Stack>
					</RailActivity>
				</Tabs.Panel>
			</Tabs.Root>
			<SnoozeHost />
		</nav>
	);
}

/**
 * The coding app's own Pinned section, out of sight: its row menus and ⌘K offer Pin and Unpin only while that section
 * is there with its list, and on this tab our Pinned group shows those sessions instead.
 */
function PinsForMenus({
	model,
	sections,
}: {
	readonly model: RailModel;
	readonly sections: readonly CodingRailSection[];
}) {
	const pinned = sections.find((section) => section.part === PINNED_SECTION);
	return pinned === undefined ? null : (
		<div hidden>
			<Section model={model} root={model.root} section={pinned} />
		</div>
	);
}

/** The one search over both tabs: the command menu, which finds sessions, projects and commands alike (also ⌘K). */
function RailSearch() {
	const { t } = useMessages(messages);
	return (
		<div className={styles.searchField} data-threads-search-field="">
			<CommandMenuButton tipSide="bottom">
				<span className={styles.searchPlaceholder}>{t("search")}</span>
				<kbd className={styles.searchShortcut}>⌘K</kbd>
			</CommandMenuButton>
		</div>
	);
}

type SectionProps = {
	readonly section: CodingRailSection;
	readonly model: RailModel;
	readonly root: WorkspaceId;
};

/**
 * A header section (an app's link) beside New. On a desktop its icon alone shows, its own words hidden from sight only
 * (threads.module.css) and said by the tooltip; on a phone, which has no hover, it is a row with its words.
 */
function HeaderAction(props: SectionProps) {
	const drawn = useRef<HTMLSpanElement>(null);
	const [name, setName] = useState("");
	return (
		<Tooltip.Root onOpenChange={(open) => open && setName(drawn.current?.textContent ?? "")}>
			<Tooltip.Trigger render={<span className={styles.headerAction} data-threads-header-action="" ref={drawn} />}>
				<Section {...props} />
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side="bottom">
					<Tooltip.Popup data-threads-header-tip="">{name}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/** A contributed rail section, drawn as the coding app draws it. */
function Section({ section, model, root }: SectionProps) {
	const Component = section.component;
	return <Component model={model} root={root} />;
}

/** A body section's heading, when it gives one. */
function SectionTitle({ section }: { readonly section: CodingRailSection }) {
	const text = useMessageText();
	if (section.slot !== "body" || section.title === undefined) return null;
	return (
		<Heading className={styles.sectionTitle} level={3} size={6}>
			{text(section.title)}
		</Heading>
	);
}

/**
 * "+ New": the start screen at the project of the person's last made session (else at the rail's root) when a session
 * can start there, else the add sheet (which its ⋯ opens anywhere); sessions picked in the add sheet go to the start
 * screen too.
 */
function NewSession({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const { root } = model;
	const links = useLinks();
	const answer = model.source.useFacts(root);
	const facts = answer.kind === "ready" ? answer.value : undefined;
	const made = useSelection(MadeSessions, { workspace: root, ...RAIL_SCREEN });
	const last = made.kind === "ready" ? made.rows[0]?.parent : undefined;
	const lastAnswer = model.source.useFacts(last);
	const lastFacts = lastAnswer.kind === "ready" ? lastAnswer.value : undefined;
	const [adding, setAdding] = useState(false);
	const start = useCallback(
		(place: WorkspaceId) =>
			links.open({ kind: "workspace", workspace: root }, { kind: "piece", piece: ["~new", place] }),
		[links, root],
	);
	const instead = useMemo(() => new Map([[SessionWorkspace.name, start]]), [start]);
	if (!model.offersAny(facts)) return null;
	const startsAt =
		last !== undefined && lastFacts?.makes.includes(SessionWorkspace.name) === true
			? last
			: facts?.makes.includes(SessionWorkspace.name) === true
				? root
				: undefined;
	return (
		<Stack align="center" className={styles.controls} direction="row">
			<Button
				className={styles.newAction}
				hierarchy="tertiary"
				iconStart={<AddIcon />}
				onClick={() => (startsAt === undefined ? setAdding(true) : start(startsAt))}
			>
				{t("new")}
			</Button>
			{adding ? (
				<AddThing
					instead={instead}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					opens
					workspace={root}
				/>
			) : null}
		</Stack>
	);
}
