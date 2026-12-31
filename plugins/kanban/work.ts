// A card's work on the board's machine, asked for by a person or an agent: what its worktree changed, and landing it.
// It is an object of its own because it needs the machines' connections, given only while an object is made: a board
// opens without them, and only what reaches the machine waits for them.

import { arr, type FacetHost, invalid, method, obj, opt, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { BoardId, BRANCHES_MAX, BranchName, Card, CardId, ChangesView, Publish } from "./contract.ts";
import { landCard, projectLocation, runOn, withLanding } from "./engine.ts";
import { baseToRead, branchesOf, changesOf, repoOf } from "./git.ts";
import { kanbanPlugin } from "./plugin.ts";
import { changeCard, KanbanStore } from "./store.ts";

/** What the server does for a card on the board's machine (see the file's comment). */
export const KanbanWork = kanbanPlugin.local("work", {
	version: 1,
	params: {},
	members: {
		changes: method(obj({ board: BoardId, card: CardId }), ChangesView),
		branches: method(obj({ board: BoardId }), arr(BranchName, { max: BRANCHES_MAX })),
		land: method(obj({ board: BoardId, card: CardId, publish: opt(Publish) }), Card),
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
				const base = await baseToRead(run, repo, card.body.base ?? row.config.base);
				const changes = await changesOf(run, card.body.worktree, base.ref);
				return { ...changes, base: base.name, files: [...changes.files] };
			},
			branches: async ({ board }, ctx) => {
				const row = await store.board({ board }, ctx);
				const location = row === null ? null : await projectLocation(row.workspace, ctx);
				if (row === null || location === null) return [];
				const run = await runOn(await ctx.get(Things, {}), keep.value, row.workspace, location.machine, ctx);
				const repo = await repoOf(run, location.folder);
				return repo === undefined ? [] : branchesOf(run, repo, BRANCHES_MAX);
			},
			land: async ({ board, card: id, publish }, ctx) => {
				const row = await store.board({ board }, ctx);
				const stored = await store.card({ board, card: id }, ctx);
				if (row === null || stored === null) throw invalid("args", "kanban: no such card");
				const landed = await landCard(await ctx.get(Things, {}), keep.value, row, stored, publish, ctx);
				// The landing read the card before the merge; its own fields go over the card as it stands now, so a
				// comment or edit made while the merge ran survives.
				return (await changeCard(store, { board, card: id }, (card) => withLanding(card, landed), ctx)) ?? landed;
			},
		};
	});
}
