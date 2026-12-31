// The Kanban plugin's board kind (`kanban.board`), its cards and everything that travels between server, worker and
// page. Data only: every facet imports this file.
//
// A card's `status` is a column id; its `stage` is read from that column. Columns are ordered as the board's
// `statuses` array is, and each has one of four stages automation can rely on. Cards live as one value of the board
// thing for this first slice: one writer at a time updates the whole value in a transaction, and cards are small.

import {
	arr,
	bool,
	EpochMs,
	editor,
	type IdOf,
	int,
	lit,
	method,
	nullable,
	obj,
	oneOf,
	opt,
	PersonId,
	participant,
	SessionId,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { kanbanPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** The four stages a column can belong to. Automation depends on the stage, never on a column's name. */
export const STAGES = ["backlog", "working", "review", "done"] as const;

/** A card's workflow stage (one of `STAGES`). */
export const Stage = oneOf(...STAGES);

/** A workflow stage (see `Stage`). */
export type Stage = Static<typeof Stage>;

/** A column's id: stable when its name changes. */
export const StatusId = str({ min: 1, max: 60 });

/** A column on a board. */
export const Status = obj({
	id: StatusId,
	name: str({ min: 1, max: 60 }),
	stage: Stage,
});

/** A column (see `Status`). */
export type Status = Static<typeof Status>;

/** A new board's columns: one per stage, in workflow order. */
export const FIRST_STATUSES: readonly Status[] = [
	{ id: "backlog", name: "Backlog", stage: "backlog" },
	{ id: "working", name: "In progress", stage: "working" },
	{ id: "review", name: "Review", stage: "review" },
	{ id: "done", name: "Done", stage: "done" },
];

/** @deprecated The settings as version 2 wrote them; frozen for the boards table's history. */
export const ConfigV2 = obj({
	/** How a card joins the base: one squashed commit, a merge commit, or its own commits replayed on it. */
	shape: oneOf("squash", "merge", "rebase"),
	/** Commands run in the card's worktree before it lands; the first that fails stops the landing. */
	checks: arr(str({ min: 1, max: 2_000 }), { max: 20 }),
	/** Land in the local base only, or push the base to its remote after landing. */
	publish: oneOf("local", "push"),
	/** The branch work bases on and lands in; empty: the repository's default. */
	base: str({ max: 200 }),
	/** Where worktrees go, relative to the repository or a full path. */
	worktrees: str({ min: 1, max: 1_000 }),
	/** Commands run in a new worktree before its agent starts. */
	setup: arr(str({ min: 1, max: 2_000 }), { max: 20 }),
	/** How many of the board's agents may hold a work slot at once. */
	atOnce: int({ min: 1, max: 50 }),
	/** Nothing new starts and running agents are stopped. */
	paused: bool(),
});

/** @deprecated The settings as version 4 wrote them; frozen for the boards table's history. */
export const ConfigV4 = obj({
	/** Whether a board session of its own watches the board and works what needs attention. */
	steward: bool(),
	/** How a card joins the base: one squashed commit, a merge commit, or its own commits replayed on it. */
	shape: oneOf("squash", "merge", "rebase"),
	/** Commands run in the card's worktree before it lands; the first that fails stops the landing. */
	checks: arr(str({ min: 1, max: 2_000 }), { max: 20 }),
	/** Land in the local base only, or push the base to its remote after landing. */
	publish: oneOf("local", "push", "pr"),
	/** The branch work bases on and lands in; empty: the repository's default. */
	base: str({ max: 200 }),
	/** Where worktrees go, relative to the repository or a full path. */
	worktrees: str({ min: 1, max: 1_000 }),
	/** Commands run in a new worktree before its agent starts. */
	setup: arr(str({ min: 1, max: 2_000 }), { max: 20 }),
	/** How many of the board's agents may hold a work slot at once. */
	atOnce: int({ min: 1, max: 50 }),
	/** Nothing new starts and running agents are stopped. */
	paused: bool(),
});

/** What landing a card does: move the base here, also push it, or leave it to a pull (or merge) request. */
export const Publish = oneOf("local", "push", "pr");

/** What landing a card does (see `Publish`). */
export type Publish = Static<typeof Publish>;

/** A board's settings, changed by people who may configure the board. */
export const Config = obj({
	/** Whether an agent may land a card waiting in Review by itself; otherwise only a person's answer lands work. */
	agentsLand: bool(),
	/** Whether a board session of its own watches the board and works what needs attention. */
	steward: bool(),
	/** How a card joins the base: one squashed commit, a merge commit, or its own commits replayed on it. */
	shape: oneOf("squash", "merge", "rebase"),
	/** Commands run in the card's worktree before it lands; the first that fails stops the landing. */
	checks: arr(str({ min: 1, max: 2_000 }), { max: 20 }),
	/** Land in the local base only, or push the base to its remote after landing. */
	publish: oneOf("local", "push", "pr"),
	/** The branch work bases on and lands in; empty: the repository's default. */
	base: str({ max: 200 }),
	/** Where worktrees go, relative to the repository or a full path. */
	worktrees: str({ min: 1, max: 1_000 }),
	/** Commands run in a new worktree before its agent starts. */
	setup: arr(str({ min: 1, max: 2_000 }), { max: 20 }),
	/** How many of the board's agents may hold a work slot at once. */
	atOnce: int({ min: 1, max: 50 }),
	/** Nothing new starts and running agents are stopped. */
	paused: bool(),
});

/** @deprecated The settings as version 3 wrote them; frozen for the boards table's history. */
export const ConfigV3 = obj({
	/** Whether a board session of its own watches the board and works what needs attention. */
	steward: bool(),
	/** How a card joins the base: one squashed commit, a merge commit, or its own commits replayed on it. */
	shape: oneOf("squash", "merge", "rebase"),
	/** Commands run in the card's worktree before it lands; the first that fails stops the landing. */
	checks: arr(str({ min: 1, max: 2_000 }), { max: 20 }),
	/** Land in the local base only, or push the base to its remote after landing. */
	publish: oneOf("local", "push"),
	/** The branch work bases on and lands in; empty: the repository's default. */
	base: str({ max: 200 }),
	/** Where worktrees go, relative to the repository or a full path. */
	worktrees: str({ min: 1, max: 1_000 }),
	/** Commands run in a new worktree before its agent starts. */
	setup: arr(str({ min: 1, max: 2_000 }), { max: 20 }),
	/** How many of the board's agents may hold a work slot at once. */
	atOnce: int({ min: 1, max: 50 }),
	/** Nothing new starts and running agents are stopped. */
	paused: bool(),
});

/** A board's settings (see `Config`). */
export type Config = Static<typeof Config>;

/** A new board's settings. */
export const FIRST_CONFIG: Config = {
	agentsLand: false,
	steward: false,
	shape: "squash",
	checks: [],
	publish: "local",
	base: "",
	worktrees: ".worktrees",
	setup: [],
	atOnce: 3,
	paused: false,
};

/**
 * A board's settings as version 1 of the store's `boards` table wrote them: no `shape`, `checks` or `publish`.
 * Frozen for the table's history; never edit it, add a version instead.
 */
export const ConfigV1 = obj({
	base: str({ max: 200 }),
	worktrees: str({ min: 1, max: 1_000 }),
	setup: arr(str({ min: 1, max: 2_000 }), { max: 20 }),
	atOnce: int({ min: 1, max: 50 }),
	paused: bool(),
});

/** What `configure` changes: fields left out stay. */
export const ConfigChange = obj({
	agentsLand: opt(bool()),
	shape: opt(oneOf("squash", "merge", "rebase")),
	checks: opt(arr(str({ min: 1, max: 2_000 }), { max: 20 })),
	publish: opt(oneOf("local", "push", "pr")),
	steward: opt(bool()),
	base: opt(str({ max: 200 })),
	worktrees: opt(str({ min: 1, max: 1_000 })),
	setup: opt(arr(str({ min: 1, max: 2_000 }), { max: 20 })),
	atOnce: opt(int({ min: 1, max: 50 })),
	paused: opt(bool()),
});

/** What `configure` changes (see `ConfigChange`). */
export type ConfigChange = Static<typeof ConfigChange>;

/** A person named on a card: its responsible person. */
export const Someone = obj({ person: PersonId, name: str({ max: 200 }) });

/** A person on a card (see `Someone`). */
export type Someone = Static<typeof Someone>;

/** The work a card's agent goes through: starting its worktree/session, or cleaning up after it. */
export const JOB_KINDS = ["start", "cleanup", "finish"] as const;

/** A card job's kind (one of `JOB_KINDS`). */
export const JobKind = oneOf(...JOB_KINDS);

/** A card job's step (one of `JOB_STEPS`). */
export const JOB_STEPS = ["queued", "worktree", "setup", "session", "assigning", "waiting"] as const;

/** A card job's step (one of `JOB_STEPS`). */
export const JobStep = oneOf(...JOB_STEPS);

/** Work the server does for a card, one step at a time, picked up again after a restart. */
export const Job = obj({ kind: JobKind, step: JobStep, since: EpochMs });

/** Work the server does for a card (see `Job`). */
export type Job = Static<typeof Job>;

/** A card's id. */
export const CardId = str({ min: 1, max: 64 });

/** A card's id (see `CardId`). */
export type CardId = Static<typeof CardId>;

/** The longest title a card may have. */
export const CARD_TITLE_MAX = 200;

/** The longest description a card may have. */
export const CARD_DESCRIPTION_MAX = 20_000;

/** The longest comment a card may have. */
export const CARD_COMMENT_MAX = 8_000;

/** The most labels a card may carry. */
export const CARD_LABELS_MAX = 20;
/** How many sessions a card keeps to archive; past it the oldest are left where they are. */
export const OLD_SESSIONS_MAX = 20;

/** The most comments a card may hold. */
export const CARD_COMMENTS_MAX = 200;

/** The most files one comment brings. */
export const COMMENT_FILES_MAX = 10;

/** One label of a card. */
export const Label = str({ min: 1, max: 40 });

/** Who wrote a card or comment. `id`: a person's id, an agent's session id, or empty for the server. */
export const Author = obj({
	kind: oneOf("person", "agent", "server"),
	id: str({ max: 100 }),
	name: str({ max: 120 }),
});

/** An author (see `Author`). */
export type Author = Static<typeof Author>;

/** One comment on a card. */
export const Comment = obj({
	id: str({ min: 1, max: 64 }),
	author: Author,
	/** Its words; empty only when it brings files. */
	text: str({ max: CARD_COMMENT_MAX }),
	at: EpochMs,
	/** The files it brought (`Attachment.attachment`), in order; one dropped since is gone from the card's files. */
	files: opt(arr(str({ min: 1, max: 64 }), { max: COMMENT_FILES_MAX })),
});

/** One comment (see `Comment`). */
export type Comment = Static<typeof Comment>;

/**
 * An agent that ended its turn without offering its card: since when, and why when its run failed. Written by the
 * engine from what the session itself reports, never by the agent.
 */
export const TurnEnded = obj({ at: EpochMs, failed: opt(str({ max: 200 })) });

/** An agent's ended turn (see `TurnEnded`). */
export type TurnEnded = Static<typeof TurnEnded>;

/** A Git branch's name, without `origin/`. */
export const BranchName = str({ min: 1, max: 200 });

/** A card as the board and its tools read it. */
export const Card = obj({
	id: CardId,
	/** Its number on the board: how people name it. */
	number: int({ min: 1 }),
	title: str({ min: 1, max: CARD_TITLE_MAX }),
	description: str({ max: CARD_DESCRIPTION_MAX }),
	/** The id of its column. */
	status: StatusId,
	/** Its place in the column, ascending. */
	order: int({ min: 0 }),
	labels: arr(Label, { max: CARD_LABELS_MAX }),
	/** Cards on this board that must reach Done first. */
	blockedBy: arr(CardId, { max: 50 }),
	archived: bool(),
	author: Author,
	createdAt: EpochMs,
	updatedAt: EpochMs,
	/** Who works the card: an agent in its own session/worktree, or the responsible person. */
	worker: oneOf("agent", "person"),
	/** The person who answers for the card; null when none was resolved. */
	responsible: nullable(Someone),
	/** Its agent's session once started. */
	session: nullable(SessionId),
	/** Sessions it let go of (stopped, or out of reach): archived once a new one has its work. */
	oldSessions: opt(arr(SessionId, { max: OLD_SESSIONS_MAX })),
	/** The branch it starts from and lands on, in place of the board's; absent, the board's. */
	base: opt(BranchName),
	branch: str({ max: 500 }),
	worktree: str({ max: 2_000 }),
	baseCommit: str({ max: 80 }),
	/** The unfinished server job, if any. */
	job: nullable(Job),
	/** What failed, in words a person can act on. */
	problem: nullable(str({ max: 4_000 })),
	/** One short line from the working agent. */
	progress: str({ max: 200 }),
	/** When `progress` last moved: what tells a quiet card from a busy one. */
	progressAt: nullable(EpochMs),
	/** Automatically start this card once room exists and its blockers are Done. */
	autoStart: bool(),
	comments: arr(Comment, { max: CARD_COMMENTS_MAX }),
	finishSummary: opt(str({ max: 20_000 })),
	/** Set while its agent's session is at rest though the card is still being worked on (see `TurnEnded`). */
	turnEnded: opt(TurnEnded),
});

/** A card as version 5 of the store's `cards` table wrote it: no `base`. Frozen for the table's history. */
export const CardV5 = obj({
	id: CardId,
	/** Its number on the board: how people name it. */
	number: int({ min: 1 }),
	title: str({ min: 1, max: CARD_TITLE_MAX }),
	description: str({ max: CARD_DESCRIPTION_MAX }),
	/** The id of its column. */
	status: StatusId,
	/** Its place in the column, ascending. */
	order: int({ min: 0 }),
	labels: arr(Label, { max: CARD_LABELS_MAX }),
	/** Cards on this board that must reach Done first. */
	blockedBy: arr(CardId, { max: 50 }),
	archived: bool(),
	author: Author,
	createdAt: EpochMs,
	updatedAt: EpochMs,
	/** Who works the card: an agent in its own session/worktree, or the responsible person. */
	worker: oneOf("agent", "person"),
	/** The person who answers for the card; null when none was resolved. */
	responsible: nullable(Someone),
	/** Its agent's session once started. */
	session: nullable(SessionId),
	/** Sessions it let go of (stopped, or out of reach): archived once a new one has its work. */
	oldSessions: opt(arr(SessionId, { max: OLD_SESSIONS_MAX })),
	branch: str({ max: 500 }),
	worktree: str({ max: 2_000 }),
	baseCommit: str({ max: 80 }),
	/** The unfinished server job, if any. */
	job: nullable(Job),
	/** What failed, in words a person can act on. */
	problem: nullable(str({ max: 4_000 })),
	/** One short line from the working agent. */
	progress: str({ max: 200 }),
	/** When `progress` last moved: what tells a quiet card from a busy one. */
	progressAt: nullable(EpochMs),
	/** Automatically start this card once room exists and its blockers are Done. */
	autoStart: bool(),
	comments: arr(Comment, { max: CARD_COMMENTS_MAX }),
	finishSummary: opt(str({ max: 20_000 })),
	/** Set while its agent's session is at rest though the card is still being worked on (see `TurnEnded`). */
	turnEnded: opt(TurnEnded),
});

/** A card as version 4 of the store's `cards` table wrote it: no `turnEnded`. Frozen for the table's history. */
export const CardV4 = obj({
	id: CardId,
	/** Its number on the board: how people name it. */
	number: int({ min: 1 }),
	title: str({ min: 1, max: CARD_TITLE_MAX }),
	description: str({ max: CARD_DESCRIPTION_MAX }),
	/** The id of its column. */
	status: StatusId,
	/** Its place in the column, ascending. */
	order: int({ min: 0 }),
	labels: arr(Label, { max: CARD_LABELS_MAX }),
	/** Cards on this board that must reach Done first. */
	blockedBy: arr(CardId, { max: 50 }),
	archived: bool(),
	author: Author,
	createdAt: EpochMs,
	updatedAt: EpochMs,
	/** Who works the card: an agent in its own session/worktree, or the responsible person. */
	worker: oneOf("agent", "person"),
	/** The person who answers for the card; null when none was resolved. */
	responsible: nullable(Someone),
	/** Its agent's session once started. */
	session: nullable(SessionId),
	/** Sessions it let go of (stopped, or out of reach): archived once a new one has its work. */
	oldSessions: opt(arr(SessionId, { max: OLD_SESSIONS_MAX })),
	branch: str({ max: 500 }),
	worktree: str({ max: 2_000 }),
	baseCommit: str({ max: 80 }),
	/** The unfinished server job, if any. */
	job: nullable(Job),
	/** What failed, in words a person can act on. */
	problem: nullable(str({ max: 4_000 })),
	/** One short line from the working agent. */
	progress: str({ max: 200 }),
	/** When `progress` last moved: what tells a quiet card from a busy one. */
	progressAt: nullable(EpochMs),
	/** Automatically start this card once room exists and its blockers are Done. */
	autoStart: bool(),
	comments: arr(Comment, { max: CARD_COMMENTS_MAX }),
	finishSummary: opt(str({ max: 20_000 })),
});

/** A comment as the store's `cards` table wrote it up to version 3: no files. Frozen for the table's history. */
const CommentV1 = obj({
	id: str({ min: 1, max: 64 }),
	author: Author,
	text: str({ min: 1, max: CARD_COMMENT_MAX }),
	at: EpochMs,
});

/** A card as version 3 of the store's `cards` table wrote it: comments brought no files. Frozen for the table's history. */
export const CardV3 = obj({
	id: CardId,
	/** Its number on the board: how people name it. */
	number: int({ min: 1 }),
	title: str({ min: 1, max: CARD_TITLE_MAX }),
	description: str({ max: CARD_DESCRIPTION_MAX }),
	/** The id of its column. */
	status: StatusId,
	/** Its place in the column, ascending. */
	order: int({ min: 0 }),
	labels: arr(Label, { max: CARD_LABELS_MAX }),
	/** Cards on this board that must reach Done first. */
	blockedBy: arr(CardId, { max: 50 }),
	archived: bool(),
	author: Author,
	createdAt: EpochMs,
	updatedAt: EpochMs,
	/** Who works the card: an agent in its own session/worktree, or the responsible person. */
	worker: oneOf("agent", "person"),
	/** The person who answers for the card; null when none was resolved. */
	responsible: nullable(Someone),
	/** Its agent's session once started. */
	session: nullable(SessionId),
	/** Sessions it let go of (stopped, or out of reach): archived once a new one has its work. */
	oldSessions: opt(arr(SessionId, { max: OLD_SESSIONS_MAX })),
	branch: str({ max: 500 }),
	worktree: str({ max: 2_000 }),
	baseCommit: str({ max: 80 }),
	/** The unfinished server job, if any. */
	job: nullable(Job),
	/** What failed, in words a person can act on. */
	problem: nullable(str({ max: 4_000 })),
	/** One short line from the working agent. */
	progress: str({ max: 200 }),
	/** When `progress` last moved: what tells a quiet card from a busy one. */
	progressAt: nullable(EpochMs),
	/** Automatically start this card once room exists and its blockers are Done. */
	autoStart: bool(),
	comments: arr(CommentV1, { max: CARD_COMMENTS_MAX }),
	finishSummary: opt(str({ max: 20_000 })),
});

/** A card as version 2 of the store's `cards` table wrote it: no `oldSessions`. Frozen for the table's history. */
export const CardV2 = obj({
	id: CardId,
	/** Its number on the board: how people name it. */
	number: int({ min: 1 }),
	title: str({ min: 1, max: CARD_TITLE_MAX }),
	description: str({ max: CARD_DESCRIPTION_MAX }),
	/** The id of its column. */
	status: StatusId,
	/** Its place in the column, ascending. */
	order: int({ min: 0 }),
	labels: arr(Label, { max: CARD_LABELS_MAX }),
	/** Cards on this board that must reach Done first. */
	blockedBy: arr(CardId, { max: 50 }),
	archived: bool(),
	author: Author,
	createdAt: EpochMs,
	updatedAt: EpochMs,
	/** Who works the card: an agent in its own session/worktree, or the responsible person. */
	worker: oneOf("agent", "person"),
	/** The person who answers for the card; null when none was resolved. */
	responsible: nullable(Someone),
	/** Its agent's session once started. */
	session: nullable(SessionId),
	branch: str({ max: 500 }),
	worktree: str({ max: 2_000 }),
	baseCommit: str({ max: 80 }),
	/** The unfinished server job, if any. */
	job: nullable(Job),
	/** What failed, in words a person can act on. */
	problem: nullable(str({ max: 4_000 })),
	/** One short line from the working agent. */
	progress: str({ max: 200 }),
	/** When `progress` last moved: what tells a quiet card from a busy one. */
	progressAt: nullable(EpochMs),
	/** Automatically start this card once room exists and its blockers are Done. */
	autoStart: bool(),
	comments: arr(CommentV1, { max: CARD_COMMENTS_MAX }),
	finishSummary: opt(str({ max: 20_000 })),
});

/**
 * A card as version 1 of the store's `cards` table wrote it: no `progressAt`. Frozen here so the table's history keeps
 * the shape chord fingerprinted on first apply; never edit it, add a new version instead.
 */
export const CardV1 = obj({
	id: CardId,
	number: int({ min: 1 }),
	title: str({ min: 1, max: CARD_TITLE_MAX }),
	description: str({ max: CARD_DESCRIPTION_MAX }),
	status: StatusId,
	order: int({ min: 0 }),
	labels: arr(Label, { max: CARD_LABELS_MAX }),
	blockedBy: arr(CardId, { max: 50 }),
	archived: bool(),
	author: Author,
	createdAt: EpochMs,
	updatedAt: EpochMs,
	worker: oneOf("agent", "person"),
	responsible: nullable(Someone),
	session: nullable(SessionId),
	branch: str({ max: 500 }),
	worktree: str({ max: 2_000 }),
	baseCommit: str({ max: 80 }),
	job: nullable(Job),
	problem: nullable(str({ max: 4_000 })),
	progress: str({ max: 200 }),
	autoStart: bool(),
	comments: arr(CommentV1, { max: CARD_COMMENTS_MAX }),
	finishSummary: opt(str({ max: 20_000 })),
});

/** A card (see `Card`). */
export type Card = Static<typeof Card>;

/** A board's state as its thing value keeps it. */
export const BoardState = obj({
	statuses: arr(Status, { min: 1, max: 30 }),
	cards: arr(Card, { max: 1_000 }),
});

/** A board's state (see `BoardState`). */
export type BoardState = Static<typeof BoardState>;

/** What `create` takes for a new card. */
export const NewCard = obj({
	title: str({ min: 1, max: CARD_TITLE_MAX }),
	description: opt(str({ max: CARD_DESCRIPTION_MAX })),
	labels: opt(arr(Label, { max: CARD_LABELS_MAX })),
	blockedBy: opt(arr(CardId, { max: 50 })),
	/** Its column; left out, the board's Backlog. */
	status: opt(StatusId),
	/** Who works it; left out, an agent. */
	worker: opt(oneOf("agent", "person")),
	/** The branch it starts from and lands on; left out or empty, the board's. */
	base: opt(str({ max: 200 })),
});

/** What `create` takes (see `NewCard`). */
export type NewCard = Static<typeof NewCard>;

/** The most cards one proposal may hold: more than a person reads through at once belongs in several. */
export const PROPOSAL_MAX = 20;

/** One card an agent proposes. */
export const ProposedCard = obj({
	title: str({ min: 1, max: CARD_TITLE_MAX }),
	description: opt(str({ max: CARD_DESCRIPTION_MAX })),
	labels: opt(arr(Label, { max: CARD_LABELS_MAX })),
});

/** What `accept` takes: the proposal's request, and the cards of it the person kept. */
export const AcceptCards = obj({
	request: str({ min: 1, max: 100 }),
	cards: arr(ProposedCard, { min: 1, max: PROPOSAL_MAX }),
});

/** What `edit` takes: only the fields given change. */
export const CardChange = obj({
	card: CardId,
	title: opt(str({ min: 1, max: CARD_TITLE_MAX })),
	description: opt(str({ max: CARD_DESCRIPTION_MAX })),
	labels: opt(arr(Label, { max: CARD_LABELS_MAX })),
	blockedBy: opt(arr(CardId, { max: 50 })),
	/** The branch it starts from and lands on; empty, the board's again. */
	base: opt(str({ max: 200 })),
});

/** What `edit` takes (see `CardChange`). */
export type CardChange = Static<typeof CardChange>;

/** What `move` takes. */
export const MoveCard = obj({ card: CardId, status: StatusId });

/** What `move` takes (see `MoveCard`). */
export type MoveCard = Static<typeof MoveCard>;

/** What `comment` takes: words, files already sent to the card, or both. */
export const CommentCard = obj({
	card: CardId,
	text: str({ max: CARD_COMMENT_MAX }),
	files: opt(arr(str({ min: 1, max: 64 }), { max: COMMENT_FILES_MAX })),
});

/** What `comment` takes (see `CommentCard`). */
export type CommentCard = Static<typeof CommentCard>;

/** What `archive` takes. */
export const ArchiveCard = obj({ card: CardId, archived: bool() });

/** What `archive` takes (see `ArchiveCard`). */
export type ArchiveCard = Static<typeof ArchiveCard>;

/** A board's one view (`kanban.board`). */
export const BoardView = kanbanPlugin.view("board");

/** The ids of columns a new board starts with. */
export const FIRST_STATUS_IDS = FIRST_STATUSES.map((status) => status.id);

/** One file a card changed, as its worktree's diff counts it. */
export const ChangedFile = obj({
	path: str({ max: 2_000 }),
	/** `null` for a binary file. */
	additions: nullable(int()),
	deletions: nullable(int()),
	/** Its `git status --porcelain` code, e.g. ` M`, `??`, `A `. */
	status: str({ max: 2 }),
});

/** A card's work against its base: the files it touched and the patch, bounded. */
export const ChangesView = obj({
	branch: str({ max: 500 }),
	base: str({ max: 200 }),
	files: arr(ChangedFile, { max: 500 }),
	patch: str({ max: 500_000 }),
	truncated: bool(),
});

/** How many branches `branches` answers. */
export const BRANCHES_MAX = 200;

/** How big one attachment may be: 32 MiB, enough for screenshots, logs and a short clip, carried in parts over the board's methods. */
export const ATTACHMENT_BYTES_MAX = 32 * 1024 * 1024;

/** How many base64 characters one part carries: comfortably under a message's limit. */
export const ATTACHMENT_PART_CHARS = 256 * 1024;

/** How many attachments one card keeps. */
export const ATTACHMENTS_MAX = 50;

/** One file on a card: its details, and how many parts its bytes are carried in. */
export const Attachment = obj({
	attachment: str({ min: 1, max: 64 }),
	card: CardId,
	name: str({ min: 1, max: 200 }),
	/** Its MIME type, as the browser gave it. */
	type: str({ max: 120 }),
	size: int({ min: 0, max: ATTACHMENT_BYTES_MAX }),
	checksum: str({ max: 64 }),
	parts: int({ min: 0 }),
	createdAt: EpochMs,
	author: Author,
});
/** One file on a card (see `Attachment`). */
export type Attachment = Static<typeof Attachment>;

/** One part of a file's bytes, base64. */
export const AttachmentPart = obj({
	attachment: str({ min: 1, max: 64 }),
	part: int({ min: 0 }),
	data: str({ max: ATTACHMENT_PART_CHARS }),
});

/** What starting an attachment answers: its id and how many parts to send. */
export const AttachmentStarted = obj({
	attachment: str({ min: 1, max: 64 }),
	parts: int({ min: 0 }),
});

/** The Kanban app's id: every board the person can reach, each with what needs them. */
export const KanbanApp = kanbanPlugin.app("todo");

/** A board: columns of cards that people and agents share. */
export const BoardKind = kanbanPlugin.thing("board", {
	version: 1,
	make: { atLeast: editor },
	state: {
		config: Config,
		statuses: arr(Status, { min: 1, max: 30 }),
		cards: arr(Card, { max: 1_000 }),
	},
	methods: {
		/** Makes a card, numbered after every card the board has had. */
		create: method(NewCard, Card),
		/** Makes a proposal's cards in Backlog, all or none; the same request again answers the cards it made. */
		accept: method(AcceptCards, arr(Card)),
		/** Changes the fields given on a card; the others stay. */
		edit: method(CardChange, Card),
		/** Moves a card to another column, at the end. Refused while a blocker is unfinished. */
		move: method(MoveCard, Card),
		/** Adds a comment to a card. */
		comment: method(CommentCard, Card),
		/** Hides or restores a card without removing its history. */
		archive: method(ArchiveCard, Card),
		/** Starts an agent card, or queues it when the board is at capacity. */
		start: method(obj({ card: CardId }), Card),
		/** Stops a card's running agent without failing the card. */
		stop: method(obj({ card: CardId }), Card),
		/** One progress line from the card's own agent. */
		progress: method(obj({ card: CardId, text: str({ max: 200 }) }), Card),
		/** Adds blocking cards from the card's own agent. */
		block: method(obj({ card: CardId, blockedBy: arr(CardId, { max: 50 }) }), Card),
		/** Offers the card for review with a summary and tests; moves it to Review. */
		ready: method(
			obj({
				card: CardId,
				summary: str({ min: 1, max: 20_000 }),
				tests: str({ max: 20_000 }),
				request: str({ min: 1, max: 200 }),
			}),
			Card,
		),
		/** Finishes a card without code (research, a question answered); refused while it has unlanded commits. */
		finish: method(obj({ card: CardId, summary: str({ min: 1, max: 20_000 }) }), Card),
		/** Changes the board's settings; fields left out stay. */
		configure: method(ConfigChange, Config),
		/**
		 * Lands the card's committed work through the board's checks and shape; answers the card. `publish` is a person's
		 * choice for this card; left out, the board's.
		 */
		land: method(obj({ card: CardId, publish: opt(Publish) }), Card),
		/** The review requests this board waits on: what a person has to land or send back. */
		reviews: method(obj({}), arr(obj({ card: CardId, request: str(), summary: str(), tests: str() }), { max: 200 })),
		/** What the card's worktree changed against the base: its files and their patch. */
		changes: method(obj({ card: CardId }), ChangesView),
		/** The repository's branches a card may start from, here and on origin, the latest worked on first. */
		branches: method(obj({}), arr(BranchName, { max: BRANCHES_MAX })),
		/** Starts a file on a card: answers its id and how many parts its bytes travel in. */
		beginAttachment: method(
			obj({
				card: CardId,
				name: str({ min: 1, max: 200 }),
				type: str({ max: 120 }),
				size: int({ min: 0, max: ATTACHMENT_BYTES_MAX }),
				checksum: str({ max: 64 }),
			}),
			AttachmentStarted,
		),
		/** Sends one part of a file's bytes, base64; a part is written once. */
		putAttachmentPart: method(
			obj({
				attachment: str({ min: 1, max: 64 }),
				part: int({ min: 0 }),
				data: str({ max: ATTACHMENT_PART_CHARS }),
			}),
		),
		/** Drops a file and its bytes. */
		dropAttachment: method(obj({ attachment: str({ min: 1, max: 64 }) })),
		/** A card's files, oldest first. */
		attachments: method(obj({ card: CardId }), arr(Attachment, { max: ATTACHMENTS_MAX })),
		/** One part of a file's bytes, base64. */
		attachmentPart: method(obj({ attachment: str({ min: 1, max: 64 }), part: int({ min: 0 }) }), str()),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["statuses", "cards", "changes", "attachments", "attachmentPart", "reviews"],
			atLeast: viewer,
		},
		write: {
			label: messages.message("tickWrite"),
			gives: [
				"read",
				"create",
				"accept",
				"edit",
				"move",
				"comment",
				"archive",
				"start",
				"stop",
				"progress",
				"block",
				"ready",
				"finish",
				"beginAttachment",
				"putAttachmentPart",
				"dropAttachment",
				"land",
				"branches",
			],
			atLeast: participant,
		},
		settings: {
			label: messages.message("tickSettings"),
			for: "people",
			gives: ["read", "config", "configure"],
			atLeast: editor,
		},
	},
	input: obj({}),
});

/** A board's id: a thing of `BoardKind`. */
export type BoardId = IdOf<typeof BoardKind>;

/** A board's id's schema (see `BoardId`). */
export const BoardId = str<BoardId>();

/**
 * A person's answer to a card's review offer: land it (`publish`: how, for this card; left out, as the board is set), or
 * send it back with what to change. Version 1 had no `publish`.
 */
export const Review = kanbanPlugin.request("review", {
	version: 2,
	input: obj({
		board: BoardId,
		card: CardId,
		number: int({ min: 1 }),
		title: str({ min: 1, max: 200 }),
		summary: str({ min: 1, max: 20_000 }),
		tests: str({ max: 20_000 }),
	}),
	answer: union([
		obj({ land: lit(true), publish: opt(Publish) }),
		obj({ land: lit(false), text: str({ min: 1, max: 8_000 }) }),
	]),
	// What version 1 wrote is whole in version 2.
	migrate: { input: (old) => old as never, answer: (old) => old as never },
	answeredBy: { atLeast: editor },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("reviewTitle"),
	describe: ({ number, title }) => `#${number} ${title}`,
	waiting: "Waiting for a person to land the card or ask for changes",
});

/**
 * Cards an agent proposes for a board: the person keeps the ones they want, which the form makes with their own rights,
 * and the answer records how many. The agent is told it settled, and reads the board for what was made.
 */
export const Proposal = kanbanPlugin.request("proposal", {
	version: 1,
	input: obj({ board: BoardId, cards: arr(ProposedCard, { min: 1, max: PROPOSAL_MAX }) }),
	answer: obj({ made: int({ min: 1, max: PROPOSAL_MAX }) }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	title: messages.message("proposalTitle"),
	describe: ({ cards }) => (cards.length === 1 ? cards[0]!.title : `${cards.length} cards: ${cards[0]!.title}, …`),
	waiting: "Waiting for a person to pick the cards",
});
