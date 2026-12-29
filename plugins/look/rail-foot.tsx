// The foot of the list: the person at the left, quiet icons at the right. The small list and the drawer of a phone keep
// the foot of Pi Roam.

import { IconButton, type IconButtonProps, Sidebar, Tooltip } from "@earendil-works/elanor-react";
import { homePath, PiMark, useLinkHref, useMe, useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { HostNeedsSeparateBar, MeModalRoute, PersonInitial } from "@earendil-works/pi-roam/v1/web/chrome";
import { type RailFootModel, RailFootView } from "@earendil-works/pi-roam/v1/web/coding";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { type ComponentType, type ReactNode, useLayoutEffect } from "react";
import { wrap } from "./built-in.ts";
import { Inbox, Layers, PanelLeft, Settings } from "./icons/lucide.tsx";
import { messages } from "./messages.ts";
import { personInList } from "./one-row.tsx";
import styles from "./rail-foot.module.css";

type Props = { readonly model: RailFootModel };

export const railFoot = wrap(
	RailFootView,
	(BuiltIn: ComponentType<Props>) =>
		function Foot({ model }: Props) {
			return model.frame.kind === "sidebar" && !model.frame.collapsed ? (
				<ListFoot model={model} />
			) : (
				<BuiltIn model={model} />
			);
		},
);

/** What a press on the switch of the things does from each state: the same turn as in Pi Roam. */
const TURN = {
	none: { next: "content", label: "showContent" },
	content: { next: "all", label: "showAll" },
	all: { next: "none", label: "hideThings" },
} as const;

function ListFoot({ model: { settings, inbox, things } }: Props) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	// The desktop app has its own button for Home.
	const app = useRegistry(HostNeedsSeparateBar) === true;
	const ThingsIcon = Layers[things.shown];
	return (
		<div className={styles.foot} data-coding-rail-foot="">
			<Person />
			{app ? null : (
				<Tip label={t("home")}>
					{(name) => (
						<a aria-label={name} className={styles.home} data-coding-pi-mark="" href={href(homePath([]))}>
							<PiMark size={14} />
						</a>
					)}
				</Tip>
			)}
			<Sidebar.Trigger
				aria-expanded
				aria-label={t("collapse")}
				// biome-ignore lint/a11y/useValidAriaValues: as in Pi Roam, `aria-expanded` says the state.
				aria-pressed={undefined}
				className={styles.collapse}
				data-coding-rail-collapse=""
				title={t("collapse")}
			>
				<PanelLeft />
			</Sidebar.Trigger>
			{inbox === undefined ? null : (
				<Icon
					aria-current={inbox.pressed ? "page" : undefined}
					aria-pressed={inbox.pressed}
					data-coding-inbox-entry=""
					label={inbox.label}
					onClick={inbox.toggle}
					tip={inbox.tip}
				>
					<Inbox />
					{inbox.waiting ? <span aria-hidden="true" className={styles.dot} data-coding-inbox-badge="" /> : null}
				</Icon>
			)}
			<Icon
				data-coding-things-switch={things.shown}
				label={t(TURN[things.shown].label)}
				onClick={() => things.show(TURN[things.shown].next)}
			>
				<ThingsIcon />
			</Icon>
			{settings === undefined ? null : (
				<Icon
					aria-pressed={settings.pressed}
					data-coding-pi-settings={settings.pressed ? "on" : "off"}
					label={t("settings")}
					onClick={settings.toggle}
				>
					<Settings />
				</Icon>
			)}
		</div>
	);
}

/** The person: a link to the own profile, as the name in the bar of the window was. While it shows, the bar has none. */
function Person() {
	const { t } = useMessages(messages);
	const me = useMe();
	const href = useModalRouteHref();
	const name = me?.kind === "person" ? me.name : undefined;
	useLayoutEffect(() => (name === undefined ? undefined : personInList()), [name]);
	if (name === undefined) return <span className={styles.person} />;
	return (
		<a aria-label={t("profile", name)} className={styles.person} data-account="" href={href(MeModalRoute)}>
			<PersonInitial name={name} size="small" />
			<span>{name}</span>
		</a>
	);
}

function Icon({
	label,
	tip = label,
	children,
	...props
}: Omit<IconButtonProps, "children"> & {
	readonly label: string;
	readonly tip?: string;
	readonly children: ReactNode;
}) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={<IconButton {...props} aria-label={label} className={styles.icon} density="compact" />}
			>
				{children}
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side="top">
					<Tooltip.Popup data-coding-tip="">{tip}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

function Tip({ label, children }: { readonly label: string; readonly children: (name: string) => React.ReactElement }) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={children(label)} />
			<Tooltip.Portal>
				<Tooltip.Positioner side="top">
					<Tooltip.Popup data-coding-tip="">{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
