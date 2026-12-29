// The row below the message box: where the session works at the left, the model and the context at the right.
//
// - `Where` is a part of the row (`composerPart`): it gets the session, so it can say the folder, the machine and the
//   branch. The button of Pi Roam for the location lies over the folder and the machine, so a press does what it did.
// - `Row` replaces `ComposerFooterView`: the pickers and the figures of Pi Roam. The styles show of the figures only
//   the meter of the context.
// - `More` puts the cost into the popover of that meter, below the context and the cache. Pi Roam
//   shows the cache there by itself when the figure of the cache is hidden.
//
// Not official: `More` finds the popover by its name on the page (`data-figure-detail`). If a new Pi Roam changes it,
// `test/names.test.ts` says so.

import { fromHome, lastName, type SessionId } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { SessionSpend, type Spend } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { SessionLocation, useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type ComposerButtonProps,
	type ComposerFooterViewProps,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { ChangesPaneToken } from "@earendil-works/pi-roam/v1/web/vcs";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { useBranch } from "./branch.ts";
import styles from "./footer.module.css";
import { Folder, GitBranch, Laptop, Server } from "./icons/lucide.tsx";
import { messages } from "./messages.ts";

/** The right side of the row. `Where` shows the location. */
export function Row({ pickers, figures }: ComposerFooterViewProps) {
	return (
		<div className={styles.run} data-look-run="">
			{pickers}
			{figures}
		</div>
	);
}

/** The left side of the row, and what the popover of the meter gets in addition. */
export function Where(part: ComposerButtonProps) {
	const { session, conversation } = part.where;
	if (session === undefined || conversation === undefined) return null;
	return (
		<>
			<Place conversation={conversation} session={session} />
			<More session={session} />
		</>
	);
}

function Place({ session, conversation }: { readonly session: SessionId; readonly conversation: ConversationKey }) {
	const at = useConversationLocation(session, conversation);
	if (at.kind !== "ready" || at.chosen === null) return null;
	return (
		<div className={styles.where} data-look-where="">
			<span className={styles.place} data-look-place="">
				<FolderName at={at.chosen} session={session} />
				<Machine machine={at.chosen.machine} session={session} />
				<SessionLocation conversation={conversation} look="icon" session={session} />
			</span>
			<Branch at={at.chosen} conversation={conversation} session={session} />
		</div>
	);
}

const HOME = ["home"] as const;

/** The last name of the folder, or `~` for the home of its machine. A chat in no project works in a folder named by its id. */
function FolderName({ session, at }: { readonly session: SessionId; readonly at: Location }) {
	const { t } = useMessages(messages);
	const files = useHeld(Files, { workspace: session, machine: at.machine }, HOME);
	const home = files.kind === "ready" ? files.held.data.home : undefined;
	const name = lastName(at.folder) || at.folder;
	const below = home?.kind === "found" ? fromHome(at.folder, home.home) : undefined;
	return (
		<span className={styles.item} data-look-folder="">
			<Folder />
			<span className={styles.name}>{below === "~" ? below : name === session ? t("scratch") : name}</span>
		</span>
	);
}

function Machine({ session, machine }: { readonly session: SessionId; readonly machine: Location["machine"] }) {
	const { t } = useMessages(messages);
	const machines = useMachines(session);
	const devices = useThings(session, { kind: ThisDevice });
	if (devices.kind !== "ready") return null;
	const here = devices.rows.some((row) => (row.thing as string) === machine);
	const name = machines.kind === "ready" ? machines.rows.find((row) => row.machine === machine)?.name : undefined;
	if (!here && name === undefined) return null;
	return (
		<span className={styles.item} data-look-machine="">
			{here ? <Laptop /> : <Server />}
			<span className={styles.name}>{here ? t("thisDevice") : name}</span>
		</span>
	);
}

/** The branch. A press opens the Changes view of the conversation, where the session has a place for it. */
function Branch({
	session,
	conversation,
	at,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly at: Location;
}) {
	const { t } = useMessages(messages);
	const branch = useBranch(session, conversation, at);
	const side = useSessionSide();
	const main = useConversationLocation(session, undefined);
	if (branch === undefined) return null;
	const words = (
		<>
			<GitBranch />
			<span className={styles.name}>{branch}</span>
		</>
	);
	if (side === undefined)
		return (
			<span className={styles.item} data-look-branch="">
				{words}
			</span>
		);
	const own = main.kind === "ready" && main.key === conversation ? undefined : conversation;
	return (
		<button
			aria-label={t("branchLabel", branch)}
			className={`${styles.item} ${styles.press}`}
			data-look-branch=""
			onClick={() => side.open(ChangesPaneToken, own)}
			type="button"
		>
			{words}
		</button>
	);
}

/** Draws the cost into the popover of the context while it is open. */
function More({ session }: { readonly session: SessionId }) {
	const mark = useRef<HTMLSpanElement>(null);
	const place = usePopoverEnd(mark);
	return (
		<>
			<span hidden ref={mark} />
			{place === undefined ? null : createPortal(<Cost session={session} />, place)}
		</>
	);
}

/** An element at the end of the popover of the context, in the footer around `mark`, while that popover is there. */
function usePopoverEnd(mark: { readonly current: HTMLElement | null }): HTMLElement | undefined {
	const [place, setPlace] = useState<HTMLElement>();
	useEffect(() => {
		const footer = mark.current?.closest("[data-composer-footer]");
		if (!footer) return;
		let end: HTMLElement | undefined;
		let frame = 0;
		// The popover comes with its trigger or a frame later, and it goes when its fade is over.
		const follow = (open: boolean, frames: number) => {
			cancelAnimationFrame(frame);
			const here = end?.isConnected === true;
			const popover = open && !here ? document.querySelector('[data-figure-detail="context"]') : null;
			if (popover !== null) {
				end = document.createElement("div");
				end.className = styles.more;
				popover.append(end);
				// Before the next paint, so the popover does not grow in front of the person.
				flushSync(() => setPlace(end));
			} else if (!open && !here) {
				end = undefined;
				setPlace(undefined);
			} else if (open !== here && frames > 0) frame = requestAnimationFrame(() => follow(open, frames - 1));
		};
		const observer = new MutationObserver(() =>
			follow(footer.querySelector('[data-figure="context"][data-popup-open]') !== null, 60),
		);
		observer.observe(footer, { subtree: true, attributeFilter: ["data-popup-open"] });
		return () => {
			observer.disconnect();
			cancelAnimationFrame(frame);
		};
	}, [mark]);
	return place;
}

const SPEND = ["spend"] as const;
type Costs = Spend["conversations"][number]["costs"];

/** What the session cost, by kind, and by agent if there are several: a press on an agent shows only its cost. */
function Cost({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const hold = useHeld(SessionSpend, { session }, SPEND);
	const [picked, setPicked] = useState<ConversationKey>();
	const spend = hold.kind === "ready" ? hold.held.data.spend : null;
	const agents = spend === null ? [] : agentsOf(spend);
	const agent = agents.find(({ conversation }) => conversation === picked);
	const shown = agent === undefined ? agents : [agent];
	const sum = (kind: keyof Costs) => shown.reduce((all, { costs }) => all + costs[kind], 0);
	const money = (amount: number | undefined) => (spend === null || amount === undefined ? "–" : t("dollars", amount));
	const nameOf = (each: (typeof agents)[number]) => (each.conversation === spend?.main ? t("costMain") : each.name);
	return (
		<section data-look-cost="">
			<header>
				<h3>{agent === undefined ? t("cost") : t("costOf", nameOf(agent))}</h3>
				<strong>{money(sum("total"))}</strong>
			</header>
			<dl>
				<Line label={t("costInput")}>{money(sum("input"))}</Line>
				<Line label={t("costOutput")}>{money(sum("output"))}</Line>
				<Line label={t("costCacheRead")}>{money(sum("cacheRead"))}</Line>
				<Line label={t("costCacheWrite")}>{money(sum("cacheWrite"))}</Line>
				<Line label={t("costLast")}>{money(lastOf(shown))}</Line>
			</dl>
			{agents.length < 2 ? null : (
				<>
					<h3>{t("costAgents")}</h3>
					<ul>
						<Agent
							cost={money(agents.reduce((all, { costs }) => all + costs.total, 0))}
							pick={setPicked}
							picked={picked}
						>
							{t("costSession")}
						</Agent>
						{agents.map((each) => (
							<Agent
								agent={each.conversation}
								cost={money(each.costs.total)}
								key={each.conversation}
								pick={setPicked}
								picked={picked}
							>
								{nameOf(each)}
							</Agent>
						))}
					</ul>
				</>
			)}
		</section>
	);
}

function Line({ label, children }: { readonly label: string; readonly children: ReactNode }) {
	return (
		<div>
			<dt>{label}</dt>
			<dd>{children}</dd>
		</div>
	);
}

/** One agent in the list of the cost. Without `agent`: the whole session. */
function Agent({
	agent,
	picked,
	pick,
	cost,
	children,
}: {
	readonly agent?: ConversationKey;
	readonly picked: ConversationKey | undefined;
	readonly pick: (agent: ConversationKey | undefined) => void;
	readonly cost: string;
	readonly children: ReactNode;
}) {
	return (
		<li>
			<button aria-pressed={agent === picked} onClick={() => pick(agent)} type="button">
				<span className={styles.name}>{children}</span>
				<span>{cost}</span>
			</button>
		</li>
	);
}

/** The main agent first, then the costliest. An agent that cost nothing is left out. */
function agentsOf({ main, conversations }: Spend): Spend["conversations"] {
	return conversations
		.filter(({ conversation, costs }) => conversation === main || costs.total > 0)
		.sort((a, b) => (a.conversation === main ? -1 : b.conversation === main ? 1 : b.costs.total - a.costs.total));
}

/** The cost of the newest answer of `agents`: unknown while one of them does not know its own. */
function lastOf(agents: Spend["conversations"]): number | undefined {
	let newest: { readonly entry: number; readonly cost: number } | undefined;
	for (const { last } of agents) {
		if (last === "unknown") return undefined;
		if (last !== null && (newest === undefined || last.entry > newest.entry)) newest = last;
	}
	return newest?.cost;
}
