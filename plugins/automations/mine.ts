// `MyAutomations` on the server: every automation the signed-in person may read, live, plus recent runs and pause
// state. Each place's `Gives` answer decides read/edit ticks for that person; the server never trusts the page.

import {
	allow,
	type CallerKey,
	type Ctx,
	callerKeyOf,
	constant,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, Gives, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { computerZone } from "./clock.ts";
import { type AutomationId, type ListedAutomation, MyAutomations, type Trigger } from "./contract.ts";
import { followed } from "./followed.ts";
import type { StoredAutomation } from "./own.ts";
import { describeTrigger, nextTimes, ScheduleError, zoneOfTrigger } from "./schedule.ts";
import { AutomationStore } from "./store.ts";

type Given = { [thing: string]: { ticks: string[] } };

/** Serves `MyAutomations` on `host`. */
export function serveMine(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		MyAutomations,
		(_params, principal, _admitted, self) => {
			const store = self.get(AutomationStore, {});
			const runtime = self.registry(ServerRuntime);
			const caller: CallerKey = callerKeyOf(callerOfPrincipal(principal));
			const rows: Watchable<readonly StoredAutomation[]> = store.rows;
			const places = self.derive([rows], ([rows]) => [...new Set(rows.map((row) => row.workspace))]);
			const given = self.follow(
				followed<Record<string, Given>>(
					() => runtime.value.host,
					"a person's automations",
					(root: Ctx<PiRoamPrincipal>, tell: (value: Record<string, Given>) => void) =>
						followGiven(root, places, caller, tell),
				),
			);
			const list = self.derive(
				[rows, given, store.paused, store.placePauses],
				([rows, byPlace, paused, placePauses]) => {
					const placePaused = new Map<WorkspaceId, boolean>(placePauses.map((row) => [row.workspace, row.paused]));
					return rows.flatMap((row): ListedAutomation[] => {
						const ticks = byPlace[row.workspace]?.[row.automation]?.ticks;
						if (ticks?.includes("read") !== true) return [];
						const { trigger, target } = row.settings;
						return [
							{
								automation: row.automation,
								workspace: row.workspace,
								name: row.name === "" ? "Automation" : row.name,
								enabled: row.enabled,
								off: row.off,
								triggerKind: trigger.kind,
								triggerSummary: describeTrigger(trigger, computerZone()),
								nextAt: row.nextAt,
								tools: target.tools,
								targetMode: target.mode,
								mayEdit: ticks.includes("edit"),
								last: row.last,
								paused: paused || placePaused.get(row.workspace) === true,
								placePaused: placePaused.get(row.workspace) === true,
								expiresAt: row.expiresAt,
							},
						];
					});
				},
			);
			const runs = self.derive([store.runs, list], ([runs, list]) => {
				const ids = new Set<AutomationId>(list.map((row) => row.automation));
				return runs.filter((row) => ids.has(row.automation)).slice(0, 300);
			});
			return {
				list,
				runs,
				paused: store.paused,
				times: async ({ trigger, count }: { trigger: Trigger; count: number }, _ctx: Ctx<PiRoamPrincipal>) => {
					if (trigger.kind !== "schedule")
						return { times: [], timeZone: "", problem: "Webhook triggers have no schedule" };
					try {
						return {
							times: nextTimes(trigger.rule, Date.now(), count, computerZone()).map((at) =>
								new Date(at).toISOString(),
							),
							timeZone: zoneOfTrigger(trigger, computerZone()),
							problem: "",
						};
					} catch (error) {
						if (error instanceof ScheduleError) return { times: [], timeZone: "", problem: error.message };
						throw error;
					}
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({}) : deny("automations: a person's own list")),
		},
	);
}

/** Follows what `caller` gets at each place, handing over all of it at each change. */
async function followGiven(
	root: Ctx<PiRoamPrincipal>,
	places: Watchable<readonly WorkspaceId[]>,
	caller: CallerKey,
	tell: (value: Record<string, Given>) => void,
): Promise<() => Promise<void>> {
	const held = new Map<WorkspaceId, { given: Given; stop(): Promise<void> }>();
	const publish = () => tell(Object.fromEntries([...held].map(([place, { given }]) => [place, given])));
	const sync = async () => {
		const wanted = new Set(places.value);
		for (const [place, each] of held) {
			if (wanted.has(place)) continue;
			held.delete(place);
			await each.stop();
		}
		for (const place of wanted) {
			if (held.has(place)) continue;
			try {
				const gives = await root.get(Gives, { workspace: place, callerKey: caller });
				const answers = await gives.answers.watch(root);
				const each = {
					given: givenOf(answers.value),
					stop: async () => {
						await answers.stop();
						gives.release();
					},
				};
				held.set(place, each);
				answers.start(async (call) => {
					each.given = call.kind === "value" ? givenOf(call.value) : {};
					if (held.get(place) === each) publish();
				});
			} catch {
				// No presence in that place: no rows from it.
			}
		}
		publish();
	};
	const watch = await places.watch(root);
	watch.start(sync);
	await sync();
	return async () => {
		await watch.stop();
		for (const each of held.values()) await each.stop();
	};
}

function givenOf(value: unknown): Given {
	if (typeof value !== "object" || value === null) return {};
	return Object.fromEntries(
		Object.entries(value as Record<string, { ticks?: readonly string[] }>).map(([thing, entry]) => [
			thing,
			{ ticks: [...(entry?.ticks ?? [])] },
		]),
	);
}
