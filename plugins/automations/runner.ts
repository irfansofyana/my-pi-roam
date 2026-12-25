// The server's automations loop: claim due scheduled slots, then deliver pending messages to their sessions. Polling
// is simple and predictable across hot swaps; the interval can be overridden for tests.

import {
	type Ctx,
	contribute,
	type EpochMs,
	type FacetHost,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sessionOf,
	sleep,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { checkRights, placeNow, sourceOf } from "./access.ts";
import { RunEntry } from "./contract.ts";
import { startingModel } from "./models.ts";
import type { PendingMessage, StoredAutomation } from "./own.ts";
import { automationsPlugin } from "./plugin.ts";
import { AutomationStore } from "./store.ts";

const pollMs = (): number => Number(process.env.AUTOMATIONS_POLL_MS || 1_000);
const SEND_MS = 90_000;
const RECONCILE_MS = (): number => Number(process.env.AUTOMATIONS_RECONCILE_MS || 10 * 60_000);

/** Serves the timer and delivery loop. */
export function serveRunner(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, automationsPlugin.id("runner"), (self) => {
		const store = self.get(AutomationStore, {});
		const runtime = self.registry(ServerRuntime);
		self.onLive(async (ctx) => {
			let tidied = 0;
			while (!ctx.abortSignal?.aborted) {
				try {
					const now = Date.now();
					await runtime.value.host.root(async (root) => {
						await store.expire({ now: now as EpochMs }, root);
						await store.claimDue({ now: now as EpochMs, limit: 20 }, root);
						await store.flushCoalesced({ now: now as EpochMs, limit: 50 }, root);
						const pending = await store.pending({ limit: 4 }, root);
						for (const message of pending) await deliver(store, message, root);
						await reconcile(store, root, now);
						if (now - tidied > 3_600_000) {
							await store.tidy({ now: now as EpochMs }, root);
							tidied = now;
						}
					}, ctx);
				} catch (error) {
					if (ctx.abortSignal?.aborted === true) return;
					if (!isChordError(error, "released")) {
						// Try again on the next look; one bad row does not stop the loop.
					}
				}
				await sleep(pollMs(), ctx);
			}
		});
	});
}

/** Delivers one pending message, settling it or leaving it pending if the server is stopping. */
async function deliver(
	store: Reference<typeof AutomationStore>,
	message: PendingMessage,
	root: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const row = (await store.get({ automation: message.automation }, root)) as StoredAutomation | null;
	if (row === null) {
		await store.settle(
			{
				automation: message.automation,
				run: message.run,
				status: "skipped",
				reason: "gone",
				error: "",
				summary: "",
				endedAt: Date.now() as EpochMs,
			},
			root,
		);
		return;
	}
	// Archived or removed place: skip this run.
	if ((await placeNow(row.workspace, root)) === undefined) {
		await store.settle(
			{
				automation: message.automation,
				run: message.run,
				status: "skipped",
				reason: "place_archived",
				error: "",
				summary: "",
				endedAt: Date.now() as EpochMs,
			},
			root,
		);
		return;
	}
	try {
		await checkRights(row.workspace, row.settings, row.actsAs, root);
	} catch (error) {
		if (!isChordError(error, "forbidden")) throw error;
		await store.settle(
			{
				automation: message.automation,
				run: message.run,
				status: "failed",
				reason: "permission",
				error: "the automation's owner may no longer run it",
				summary: "",
				endedAt: Date.now() as EpochMs,
			},
			root,
		);
		await store.switchOn({ automation: message.automation, on: false, off: "approval" }, root);
		return;
	}
	try {
		const session = await targetSession(row, message, root);
		const bounded = withAbortSignal(AbortSignal.timeout(SEND_MS), root);
		const control = await root.get(SessionControl, { session });
		try {
			await control.send(
				{
					text: message.text,
					author: { kind: "plugin", plugin: automationsPlugin.name, name: `Automation: ${row.name}` },
					entry: { kind: RunEntry.kind, data: message.note },
					requestId: `${message.automation}:${message.run}`,
					whenBusy: row.settings.target.delivery,
				},
				bounded,
			);
		} finally {
			control.release();
		}
		await store.markDelivered({ automation: message.automation, run: message.run, session }, root);
	} catch (error) {
		if (root.abortSignal?.aborted === true) throw error;
		await store.settle(
			{
				automation: message.automation,
				run: message.run,
				status: "failed",
				reason: "delivery_failed",
				error: errorText(error).slice(0, 500),
				summary: "",
				endedAt: Date.now() as EpochMs,
			},
			root,
		);
	}
}

/** Resolves or creates the target session for a pending run. */
async function targetSession(
	row: StoredAutomation,
	message: PendingMessage,
	root: Ctx<PiRoamPrincipal>,
): Promise<SessionId> {
	const target = row.settings.target;
	if (target.mode === "existing_session") {
		if (target.session !== "") return target.session as SessionId;
		throw new Error("automations: existing-session target has no session");
	}
	const things = await root.get(Things, {});
	const model = target.model ?? (await startingModel(row.workspace, root));
	const { workspace } = await makeWorkspace(
		things,
		SessionWorkspace,
		{
			workspace: row.workspace,
			name: message.title,
			input: { model },
			by: sourceOf(row.actsAs, automationsPlugin.name) as never,
		},
		root,
	);
	return sessionOf(workspace);
}

/** Reads stale running runs' sessions without waking an agent and settles runs whose report was lost. */
export async function reconcile(
	store: Reference<typeof AutomationStore>,
	root: Ctx<PiRoamPrincipal>,
	now: number,
): Promise<void> {
	const stale = await store.staleRuns({ before: (now - RECONCILE_MS()) as EpochMs, limit: 10 }, root);
	for (const run of stale) {
		if (run.session === "") {
			await store.settle(
				{
					automation: run.automation,
					run: run.run,
					status: "failed",
					reason: "lost_report",
					error: "The run ended without a session or run report.",
					summary: "",
					endedAt: now as EpochMs,
				},
				root,
			);
			continue;
		}
		let answer: Awaited<ReturnType<Awaited<ReturnType<Ctx<PiRoamPrincipal>["get"]>>["answer"]>> | undefined;
		try {
			const control = await root.get(SessionControl, { session: run.session });
			try {
				answer = await control.answer({ entries: 100 }, root);
			} finally {
				control.release();
			}
		} catch {
			root.abortSignal?.throwIfAborted();
			if (now - run.startedAt <= RECONCILE_MS() * 6) continue;
			await store.settle(
				{
					automation: run.automation,
					run: run.run,
					status: "failed",
					reason: "lost_report",
					error: "The run's session could not be read for a report.",
					summary: "",
					endedAt: now as EpochMs,
				},
				root,
			);
			continue;
		}
		if (answer.state !== "idle") continue;
		const found = [...answer.answers]
			.reverse()
			.find(
				(entry) =>
					entry.at >= run.at && entry.author?.kind === "plugin" && entry.author.plugin === automationsPlugin.name,
			);
		if (found !== undefined) {
			await store.settle(
				{
					automation: run.automation,
					run: run.run,
					status: "done",
					reason: "reconciled",
					error: "",
					summary: firstLine(found.text),
					endedAt: found.at,
				},
				root,
			);
		} else {
			await store.settle(
				{
					automation: run.automation,
					run: run.run,
					status: "failed",
					reason: "lost_report",
					error: "The run's session is idle but no run report arrived.",
					summary: "",
					endedAt: now as EpochMs,
				},
				root,
			);
		}
	}
}

function firstLine(text: string): string {
	const line = text.split(/\r?\n/).find((each) => each.trim() !== "") ?? "";
	return line.trim().slice(0, 250);
}

function errorText(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
