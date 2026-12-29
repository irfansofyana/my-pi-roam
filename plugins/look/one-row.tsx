// One row at the top of the desktop app: the tabs of a session stand in the bar of the window.
//
// Pi Roam has this row already, in a browser: the bar lies over the app, and the grid of panes puts its tabs into the
// free space of the bar, or below it where there is too little. In the macOS app the host asks for a bar of its own
// (`HostNeedsSeparateBar`), and a plugin cannot take that back. So this file does for the app what the frame of Pi Roam
// does for a browser, with the parts of Pi Roam:
//
// - `Bar` draws the bar of Pi Roam in its row form, while the coding app shows. The bar marks what it takes in the row.
//   It also leaves the name of the person out while the foot of the list has it (`rail-foot.tsx`).
// - `Grid` gives the grid of panes the free space of that bar, through the named context that the grid reads.
//   Pi Roam decides the rest: which tabs go up, how far they keep from the window's buttons, and when there is no room.
// - `look.css` (section 9) sets the height of the row, as the frame does.
//
// Not official: a replacement of `PaneLayout` does not get the built-in grid, so it is read from `Components`. If a new
// Pi Roam changes one of these parts, `check` finds it on the page, and the app has its two rows again.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { contribute, until } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, namedContext } from "@earendil-works/pi-roam/v1/web";
import {
	HostNeedsSeparateBar,
	type RowSpan,
	TitleBarView,
	type TitleBarViewProps,
	type TitleRow,
} from "@earendil-works/pi-roam/v1/web/chrome";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { PaneLayout, type PaneLayoutProps } from "@earendil-works/pi-roam/v1/web/layout";
import { type ComponentType, useLayoutEffect, useSyncExternalStore } from "react";
import { lookPlugin } from "./plugin.ts";

/** The row of the window that the grid of panes and the bar read, by the name that the chrome gave it. */
const Row = namedContext<TitleRow | null>("pi.chrome.title-row", null);

/** The free space beside what the bar shows: its items, the title and the account. */
class BarRow implements TitleRow {
	readonly #taken = new Set<HTMLElement>();
	readonly #watchers = new Set<() => void>();
	readonly #boxes = new ResizeObserver(() => this.#tell());
	/** The host moves its buttons with properties on the root. */
	readonly #host = new MutationObserver(() => this.#tell());

	readonly free = (): readonly RowSpan[] => {
		const bar = [...this.#taken][0]?.closest("[data-title-bar]");
		if (bar === undefined || bar === null) return [];
		const row = bar.getBoundingClientRect();
		const gap = Number.parseFloat(getComputedStyle(bar).columnGap) || 0;
		const boxes = [...this.#taken].map((it) => it.getBoundingClientRect()).filter(({ width }) => width > 0);
		const spans: RowSpan[] = [];
		let left = row.left;
		for (const box of boxes.sort((a, b) => a.left - b.left)) {
			spans.push({ left, right: box.left - gap });
			left = Math.max(left, box.right + gap);
		}
		spans.push({ left, right: row.right });
		return spans.filter((span) => span.right > span.left);
	};

	readonly watch = (changed: () => void): (() => void) => {
		if (this.#watchers.size === 0) this.#host.observe(document.documentElement, { attributeFilter: ["style"] });
		this.#watchers.add(changed);
		return () => {
			this.#watchers.delete(changed);
			if (this.#watchers.size === 0) this.#host.disconnect();
		};
	};

	readonly take = (element: HTMLElement): (() => void) => {
		const bar = element.closest("[data-title-bar]");
		this.#taken.add(element);
		this.#boxes.observe(element);
		if (bar !== null) this.#boxes.observe(bar);
		this.#tell();
		return () => {
			this.#taken.delete(element);
			this.#boxes.unobserve(element);
			if (bar !== null && this.#taken.size === 0) this.#boxes.unobserve(bar);
			this.#tell();
		};
	};

	#tell(): void {
		for (const changed of this.#watchers) changed();
	}
}

const row = new BarRow();

/**
 * Whether the tabs may go up: the host has a bar of its own (`app`), the coding app shows (`coding`), and nothing went
 * wrong in this page (`broken`). `person`: the foot of the list shows the person.
 */
const state = { app: false, coding: 0, broken: false, person: 0, listeners: new Set<() => void>() };
function change(next: Partial<Omit<typeof state, "listeners">>): void {
	Object.assign(state, next);
	for (const listener of state.listeners) listener();
}
function useState(read: () => boolean): boolean {
	return useSyncExternalStore((listener) => {
		state.listeners.add(listener);
		return () => state.listeners.delete(listener);
	}, read);
}
const useOneRow = () => useState(() => state.app && state.coding > 0 && !state.broken);

/** Says that the foot of the list shows the person, until the returned function is called. */
export function personInList(): () => void {
	change({ person: state.person + 1 });
	return () => change({ person: state.person - 1 });
}

/**
 * Goes back to two rows if a part of the page is not where it was: the list must keep the height of the row free, and
 * the grid must have decided about its tabs. Otherwise something could stand under the buttons of the window.
 */
function check(): void {
	const bar = document.querySelector('[data-title-bar][data-top-bar="row"]');
	if (bar === null) return;
	const height = bar.getBoundingClientRect().height;
	const room =
		document.querySelector("[data-coding-sidebar] [data-coding-title-row]")?.getBoundingClientRect().height ?? 0;
	const grid = document.querySelector('[data-coding-app="desktop"] [data-pane-layout]');
	const decided = grid === null || grid.querySelector("[data-title-row]") !== null;
	if (height > 0 && room >= height - 1 && decided) return;
	console.warn("look: Pi Roam changed its title row, so the window has two rows");
	change({ broken: true });
}

/** The bar of the window: in its row form over the coding app, otherwise as Pi Roam draws it. */
function Bar(model: TitleBarViewProps) {
	const one = useOneRow() && model.form === "desktop";
	const inList = useState(() => state.person > 0);
	const { BuiltIn } = model;
	useLayoutEffect(() => {
		if (!one) return;
		const frame = requestAnimationFrame(check);
		return () => cancelAnimationFrame(frame);
	}, [one]);
	return (
		<Row.Provider value={one ? row : null}>
			<BuiltIn {...model} account={inList ? null : model.account} form={one ? "row" : model.form} />
		</Row.Provider>
	);
}

/** The grid of panes of Pi Roam, which `rows` finds. */
let BuiltInGrid: ComponentType<PaneLayoutProps> | undefined;

/** The grid of panes: the one at the top of the window reads the row of `Bar`. */
function Grid(props: PaneLayoutProps) {
	const one = useOneRow() && props.extendIntoTitleBar === true;
	useLayoutEffect(() => {
		if (!one) return;
		const frame = requestAnimationFrame(check);
		return () => cancelAnimationFrame(frame);
	}, [one]);
	if (BuiltInGrid === undefined) return null;
	const grid = <BuiltInGrid {...props} />;
	return one ? <Row.Provider value={row}>{grid}</Row.Provider> : grid;
}

/** In the list of the coding app, which stays mounted while the app shows: it draws nothing and says that it is there. */
function CodingShows() {
	useLayoutEffect(() => {
		change({ coding: state.coding + 1 });
		return () => change({ coding: state.coding - 1 });
	}, []);
	return null;
}

/** Puts the tabs into the bar where the host has a bar of its own: the desktop app. A browser has one row already. */
export function oneRow(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, lookPlugin.id("one-row"), (self) => {
		const components = self.registry(Components);
		const separate = self.registry(HostNeedsSeparateBar);
		const bar = componentOf(TitleBarView, Bar, { replaces: true });
		const parts = self.writable<readonly ReturnType<typeof componentOf>[]>([bar]);
		self.contribute(Components, parts);
		self.onLive(async (ctx) => {
			// The host bridge says it a moment later. In a browser nobody says it, and this waits until the page ends.
			await until(separate, (yes) => yes, ctx);
			const found = components.value.get(PaneLayout.name)?.value.component;
			if (found === undefined) return;
			// Registered for this token, so with its props.
			BuiltInGrid = found as unknown as ComponentType<PaneLayoutProps>;
			parts.set([bar, componentOf(PaneLayout, Grid, { replaces: true })]);
			change({ app: true });
		});
	});
	contribute(host, lookPlugin.id("coding-shows"), (self) =>
		self.contribute(CodingRailSections, [
			{ slot: "header", part: lookPlugin.id("coding-shows"), order: 99, component: CodingShows },
		]),
	);
}
