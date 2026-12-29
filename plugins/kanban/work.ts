// A card's work on the board's machine, asked for by a person or an agent: what its worktree changed, and landing it.
// It is an object of its own because it needs the machines' connections, given only while an object is made: a board
// opens without them, and only what reaches the machine waits for them.

import { type FacetHost, invalid, method, obj, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { BoardId, Card, CardId, ChangesView } from "./contract.ts";
import { landCard, projectLocation, runOn } from "./engine.ts";
import { baseBranch, changesOf, repoOf } from "./git.ts";
import { kanbanPlugin } from "./plugin.ts";
import { KanbanStore } from "./store.ts";

/** What the server does for a card on the board's machine (see the file's comment). */
export const KanbanWork = kanbanPlugin.local("work", {
	version: 1,
	params: {},
	members: {
		changes: method(obj({ board: BoardId, card: CardId }), ChangesView),
		land: method(obj({ board: BoardId, card: CardId }), Card),
	},
});

/** Serves the cards' work on `host`. */
export function serveWork(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(KanbanWork, (_params, self) => {
		const store = self.get(KanbanStore, {});
		const keep = self.registry(MachineConnections);
		return {
			changes: async ({ board, card: id }, ctx) => {
				const row = await store.board({ board }, ctx);
				const card = await store.card({ board, card: id }, ctx);
				if (row === null || card === null) throw invalid("args", "kanban: no such card");
				if (card.body.worktree === "") throw invalid("args", "kanban: this card has no worktree yet");
				const location = await projectLocation(row.workspace, ctx);
				if (location === null) {
					throw invalid("args", "kanban: the project has no folder in its Session defaults");
				}
				const things = await ctx.get(Things, {});
				const run = await runOn(things, keep.value, row.workspace, location.machine, ctx);
				const repo = await repoOf(run, location.folder);
				if (repo === undefined) throw invalid("args", "kanban: the project folder is not a Git repository");
				const base = await baseBranch(run, repo, row.config.base);
				const changes = await changesOf(run, card.body.worktree, base);
				return { ...changes, files: [...changes.files] };
			},
			land: async ({ board, card: id }, ctx) => {
				const row = await store.board({ board }, ctx);
				const stored = await store.card({ board, card: id }, ctx);
				if (row === null || stored === null) throw invalid("args", "kanban: no such card");
				const landed = await landCard(await ctx.get(Things, {}), keep.value, row, stored, ctx);
				// The landing read the card before the merge; its own fields go over the card as it stands now, so a
				// comment or edit made while the merge ran survives.
				const fresh = await store.card({ board, card: id }, ctx);
				if (fresh === null) return landed;
				const body: Card = {
					...fresh.body,
					status: landed.status,
					progress: landed.progress,
					progressAt: landed.progressAt,
					problem: landed.problem,
					job: landed.job,
					session: landed.session,
					branch: landed.branch,
					worktree: landed.worktree,
					baseCommit: landed.baseCommit,
					updatedAt: landed.updatedAt,
				};
				return (await store.putCard({ board, card: id, body, expectedRev: fresh.rev }, ctx)).body;
			},
		};
	});
}
