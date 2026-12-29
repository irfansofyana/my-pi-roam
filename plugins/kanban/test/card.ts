// A card for a test, whole but for what the case says of it.

import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { Card } from "../contract.ts";

const NOW = 1_800_000_000_000 as EpochMs;

/** Long enough ago for a working card to be quiet. */
export const LONG_AGO = () => (Date.now() - 20 * 60_000) as EpochMs;

export function card(overrides: Partial<Card> & { readonly id: string }): Card {
	return {
		number: 1,
		title: overrides.id,
		description: "",
		status: "backlog",
		order: 1024,
		labels: [],
		blockedBy: [],
		archived: false,
		author: { kind: "person", id: ids.person("anna"), name: "Anna" },
		createdAt: NOW,
		updatedAt: NOW,
		worker: "agent",
		responsible: null,
		session: null,
		branch: "",
		worktree: "",
		baseCommit: "",
		job: null,
		problem: null,
		progress: "",
		progressAt: null,
		autoStart: false,
		comments: [],
		...overrides,
	};
}
