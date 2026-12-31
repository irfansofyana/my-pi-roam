// The board kind on the server: cards are numbered per board, labels are cleaned, dependencies are checked, blocked
// cards cannot move forward until their blockers are Done, comments carry their author, and a viewer only reads.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { BoardKind } from "../contract.ts";
import { kanbanPlugin } from "../plugin.ts";
import server from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof BoardKind>;
beforeEach(async () => {
	k = await kindServer({ name: kanbanPlugin.name, root: ROOT, server }, BoardKind, context);
});
afterEach(async () => {
	await k.close();
});

/** Runs `body` as an Editor of a new board. */
async function asEditor(body: Parameters<typeof k.holding>[3]): Promise<void> {
	const ann = await k.person("Ann");
	const board = await k.thingIn(k.pi, "Board", {});
	await k.role(k.pi, board, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, board, body);
}

describe("proposed cards", () => {
	it("makes them once per proposal, in order, numbered after the board's own", async () => {
		await asEditor(async (ref, ctx) => {
			await ref.create!({ title: "Already here" }, ctx);
			const cards = [
				{ title: " One ", labels: ["api"] },
				{ title: "Two", description: "Why." },
			];
			const made = await ref.accept!({ request: "r1", cards }, ctx);
			assert.deepEqual(
				made.map((card) => [card.number, card.title, card.status]),
				[
					[2, "One", "backlog"],
					[3, "Two", "backlog"],
				],
			);
			assert.ok(made[0]!.order < made[1]!.order);
			const again = await ref.accept!({ request: "r1", cards }, ctx);
			assert.deepEqual(
				again.map((card) => card.id),
				made.map((card) => card.id),
			);
			await until(ref.cards!, (all) => all.length === 3, within("three cards", ctx));
			assert.equal((await ref.create!({ title: "Next" }, ctx)).number, 4);
		});
	});

	it("makes none when one of them is refused", async () => {
		await asEditor(async (ref, ctx) => {
			await refused(ref.accept!({ request: "r2", cards: [{ title: "Fine" }, { title: "   " }] }, ctx), "invalid");
			await ref.create!({ title: "First" }, ctx);
			await until(ref.cards!, (all) => all.length === 1, within("one card", ctx));
		});
	});
});

describe("board cards", () => {
	it("creates numbered cards, cleans labels, edits, moves and comments on them", async () => {
		const ann = await k.person("Ann");
		const board = await k.thingIn(k.pi, "Board", {});
		await k.role(k.pi, board, { kind: "person", person: ann.person }, "editor");
		await k.holding(ann, k.pi, board, async (ref, ctx) => {
			const first = await ref.create!(
				{ title: "  First card  ", description: "What to do.", labels: [" ui ", "ui", "bug"] },
				ctx,
			);
			assert.equal(first.number, 1);
			assert.equal(first.title, "First card");
			assert.deepEqual(first.labels, ["ui", "bug"]);
			assert.equal(first.status, "backlog");
			assert.equal(first.author.kind, "person");
			assert.equal(first.author.id, ann.person);

			const second = await ref.create!({ title: "Second card", blockedBy: [first.id] }, ctx);
			assert.equal(second.number, 2);
			await refused(ref.move!({ card: second.id, status: "working" }, ctx), "invalid");

			const moved = await ref.move!({ card: first.id, status: "done" }, ctx);
			assert.equal(moved.status, "done");
			const started = await ref.move!({ card: second.id, status: "working" }, ctx);
			assert.equal(started.status, "working");

			const edited = await ref.edit!({ card: second.id, title: "Second card, refined", labels: ["api"] }, ctx);
			assert.equal(edited.title, "Second card, refined");
			assert.deepEqual(edited.labels, ["api"]);
			assert.equal(edited.blockedBy[0], first.id);

			const commented = await ref.comment!({ card: second.id, text: "  Looks good  " }, ctx);
			assert.equal(commented.comments.length, 1);
			assert.equal(commented.comments[0]?.text, "Looks good");
			assert.equal(commented.comments[0]?.author.kind, "person");

			const archived = await ref.archive!({ card: first.id, archived: true }, ctx);
			assert.equal(archived.archived, true);

			await until(ref.cards!, (cards) => cards.length === 2, within("the cards", ctx));
		});
	});

	it("refuses blank titles, unknown columns, unknown blockers, self-blocks, cycles and blank comments", async () => {
		const ann = await k.person("Ann");
		const board = await k.thingIn(k.pi, "Board", {});
		await k.role(k.pi, board, { kind: "person", person: ann.person }, "editor");
		await k.holding(ann, k.pi, board, async (ref, ctx) => {
			await refused(ref.create!({ title: "   " }, ctx), "invalid");
			await refused(ref.create!({ title: "Bad column", status: "nowhere" }, ctx), "invalid");
			await refused(ref.create!({ title: "Bad blocker", blockedBy: ["missing"] }, ctx), "invalid");
			const one = await ref.create!({ title: "One" }, ctx);
			const two = await ref.create!({ title: "Two", blockedBy: [one.id] }, ctx);
			await refused(ref.edit!({ card: one.id, blockedBy: [two.id] }, ctx), "invalid");
			await refused(ref.edit!({ card: one.id, blockedBy: [one.id] }, ctx), "invalid");
			await refused(ref.comment!({ card: one.id, text: "   " }, ctx), "invalid");
			await refused(ref.move!({ card: one.id, status: "nowhere" }, ctx), "invalid");
		});
	});

	it("lets a viewer read the board but not change it", async () => {
		const ann = await k.person("Ann");
		const bob = await k.person("Bob");
		const board = await k.thingIn(k.pi, "Board", {});
		await k.role(k.pi, board, { kind: "person", person: ann.person }, "editor");
		await k.holding(ann, k.pi, board, async (ref, ctx) => {
			await ref.create!({ title: "Visible to viewers" }, ctx);
		});
		await k.role(k.pi, board, { kind: "person", person: bob.person }, "viewer");
		await k.holding(bob, k.pi, board, async (ref, ctx) => {
			await until(ref.cards!, (cards) => cards.length === 1, within("the cards", ctx));
			assert.equal(ref.create, undefined);
			assert.equal(ref.edit, undefined);
			assert.equal(ref.move, undefined);
			assert.equal(ref.comment, undefined);
			assert.equal(ref.archive, undefined);
		});
	});
	it("allows one board per place and lets only an editor configure its settings", async () => {
		const ann = await k.person("Ann");
		const bob = await k.person("Bob");
		const board = await k.thingIn(k.pi, "Board", {});
		await refused(k.thingIn(k.pi, "Another board", {}), "invalid");
		await k.role(k.pi, board, { kind: "person", person: ann.person }, "editor");
		await k.role(k.pi, board, { kind: "person", person: bob.person }, "participant");
		await k.holding(ann, k.pi, board, async (ref, ctx) => {
			assert.equal(ref.config!.value.atOnce, 3);
			await ref.configure!(
				{
					base: "main",
					worktrees: "../worktrees",
					setup: ["npm ci"],
					atOnce: 5,
					paused: true,
					shape: "rebase",
					checks: ["npm test"],
					publish: "pr",
					steward: true,
				},
				ctx,
			);
			await until(ref.config!, (config) => config.atOnce === 5 && config.paused, within("the config", ctx));
			assert.deepEqual(ref.config!.value.setup, ["npm ci"]);
			// Every field a change names is kept: landing shape, checks, publish and the steward too.
			assert.equal(ref.config!.value.shape, "rebase");
			assert.deepEqual(ref.config!.value.checks, ["npm test"]);
			assert.equal(ref.config!.value.publish, "pr");
			assert.equal(ref.config!.value.steward, true);
			// A change that names none of them leaves them as they were.
			await ref.configure!({ atOnce: 4 }, ctx);
			await until(ref.config!, (config) => config.atOnce === 4, within("the config", ctx));
			assert.equal(ref.config!.value.shape, "rebase");
			assert.equal(ref.config!.value.steward, true);
		});
		await k.holding(bob, k.pi, board, async (ref) => {
			assert.equal(ref.configure, undefined);
			assert.equal(ref.config, undefined);
		});
	});
	it("lets an agent land only where a person allowed it, and only a card in Review", async () => {
		const ann = await k.person("Ann");
		const session = ids.session("agent");
		const place = await k.workspace(session);
		const board = await k.thingIn(place, "Board", {});
		await k.role(place, board, { kind: "person", person: ann.person }, "editor");
		const agent = { kind: "worker", session } as const;
		const card = await k.holding(ann, place, board, async (ref, ctx) => {
			assert.equal(ref.config!.value.agentsLand, false, "a new board leaves landing to people");
			return ref.create!({ title: "Work" }, ctx);
		});
		await k.holding(agent, place, board, async (ref, ctx) => {
			await assert.rejects(ref.land!({ card: card.id }, ctx), /agents may not land work/);
			if (ref.configure !== undefined) {
				await assert.rejects(ref.configure({ agentsLand: true }, ctx), /only a person/);
			}
		});
		await k.holding(ann, place, board, async (ref, ctx) => {
			await ref.configure!({ agentsLand: true }, ctx);
			await until(ref.config!, (config) => config.agentsLand, within("the config", ctx));
		});
		await k.holding(agent, place, board, async (ref, ctx) => {
			await assert.rejects(ref.land!({ card: card.id }, ctx), /only a card in Review/);
		});
	});

	it("keeps the branch a card starts from, by its own name, until it is cleared", async () => {
		await asEditor(async (ref, ctx) => {
			const plain = await ref.create!({ title: "Plain", base: "  " }, ctx);
			assert.equal(plain.base, undefined);
			const { id, base } = await ref.create!({ title: "Stacked", base: " origin/feat/api " }, ctx);
			assert.equal(base, "feat/api");
			assert.equal((await ref.edit!({ card: id, title: "Renamed" }, ctx)).base, "feat/api");
			assert.equal((await ref.edit!({ card: id, base: "feat/web" }, ctx)).base, "feat/web");
			assert.equal((await ref.edit!({ card: id, base: "" }, ctx)).base, undefined);
			await ref.start!({ card: id }, ctx);
			await assert.rejects(ref.edit!({ card: id, base: "feat/api" }, ctx), /the card is busy/);
		});
	});

	it("leaves a card's branch to people where agents land work", async () => {
		const ann = await k.person("Ann");
		const session = ids.session("agent");
		const place = await k.workspace(session);
		const board = await k.thingIn(place, "Board", {});
		await k.role(place, board, { kind: "person", person: ann.person }, "editor");
		const agent = { kind: "worker", session } as const;
		const card = await k.holding(agent, place, board, (ref, ctx) =>
			ref.create!({ title: "Work", base: "feat/api" }, ctx),
		);
		assert.equal(card.base, "feat/api", "an agent may stack a card a person will land");
		await k.holding(ann, place, board, async (ref, ctx) => {
			await ref.configure!({ agentsLand: true }, ctx);
		});
		await k.holding(agent, place, board, async (ref, ctx) => {
			await assert.rejects(ref.create!({ title: "More", base: "main" }, ctx), /only a person picks/);
			await assert.rejects(ref.edit!({ card: card.id, base: "main" }, ctx), /only a person picks/);
			await ref.edit!({ card: card.id, title: "Still mine to name" }, ctx);
		});
	});

	it("queues a stopped card in Backlog when the board is full, and moving it by hand unqueues it", async () => {
		const ann = await k.person("Ann");
		const board = await k.thingIn(k.pi, "Board", {});
		await k.role(k.pi, board, { kind: "person", person: ann.person }, "editor");
		await k.holding(ann, k.pi, board, async (ref, ctx) => {
			await ref.configure!({ atOnce: 1 }, ctx);
			const first = await ref.create!({ title: "First" }, ctx);
			const second = await ref.create!({ title: "Second" }, ctx);
			await ref.start!({ card: first.id }, ctx);
			await ref.stop!({ card: first.id }, ctx);
			await ref.start!({ card: second.id }, ctx);
			// The queue is read from Backlog: a card left in In progress would wait forever.
			const queued = await ref.start!({ card: first.id }, ctx);
			assert.equal(queued.status, "backlog");
			assert.equal(queued.autoStart, true);
			const moved = await ref.move!({ card: first.id, status: "working" }, ctx);
			assert.equal(moved.autoStart, false);
		});
	});

	it("keeps every change made to a card at the same time", async () => {
		await asEditor(async (ref, ctx) => {
			const { id } = await ref.create!({ title: "Busy" }, ctx);
			await Promise.all([
				...Array.from({ length: 10 }, (_, at) => ref.comment!({ card: id, text: `Comment ${at}` }, ctx)),
				ref.edit!({ card: id, title: "Busier" }, ctx),
				ref.move!({ card: id, status: "review" }, ctx),
			]);
			const now = await ref.edit!({ card: id, labels: ["all"] }, ctx);
			assert.equal(new Set(now.comments.map((comment) => comment.text)).size, 10);
			assert.deepEqual([now.title, now.status], ["Busier", "review"]);
			await Promise.all([ref.configure!({ atOnce: 2 }, ctx), ref.configure!({ steward: true }, ctx)]);
			await until(ref.config!, (config) => config.atOnce === 2 && config.steward, within("both settings", ctx));
		});
	});

	it("never starts more cards than the board takes, however many are started at once", async () => {
		await asEditor(async (ref, ctx) => {
			await ref.configure!({ atOnce: 2 }, ctx);
			const cards = [];
			for (const title of ["One", "Two", "Three", "Four"]) cards.push(await ref.create!({ title }, ctx));
			const now = await Promise.all(cards.map((card) => ref.start!({ card: card.id }, ctx)));
			assert.equal(now.filter((card) => card.job !== null).length, 2);
			const queued = now.filter((card) => card.job === null);
			assert.deepEqual(
				queued.map((card) => [card.status, card.autoStart]),
				[
					["backlog", true],
					["backlog", true],
				],
			);
		});
	});

	it("takes a card's agent off it when a person archives it or takes it out of work", async () => {
		await asEditor(async (ref, ctx) => {
			await ref.configure!({ atOnce: 1 }, ctx);
			const first = await ref.create!({ title: "First" }, ctx);
			await ref.start!({ card: first.id }, ctx);
			const archived = await ref.archive!({ card: first.id, archived: true }, ctx);
			assert.deepEqual([archived.job, archived.session, archived.progress], [null, null, "Stopped"]);
			const second = await ref.create!({ title: "Second" }, ctx);
			assert.notEqual((await ref.start!({ card: second.id }, ctx)).job, null, "its place is free");
			const back = await ref.move!({ card: second.id, status: "backlog" }, ctx);
			assert.deepEqual([back.job, back.autoStart], [null, false]);
			const third = await ref.create!({ title: "Third" }, ctx);
			assert.notEqual((await ref.start!({ card: third.id }, ctx)).job, null);
			assert.equal((await ref.move!({ card: third.id, status: "done" }, ctx)).job, null);
		});
	});

	it("lets an agent close a card nobody worked on, but not work that was never landed", async () => {
		const ann = await k.person("Ann");
		const session = ids.session("agent");
		const place = await k.workspace(session);
		const board = await k.thingIn(place, "Board", {});
		await k.role(place, board, { kind: "person", person: ann.person }, "editor");
		const [idle, started] = await k.holding(ann, place, board, async (ref, ctx) => {
			const one = await ref.create!({ title: "Idle" }, ctx);
			const two = await ref.create!({ title: "Started" }, ctx);
			await ref.start!({ card: two.id }, ctx);
			return [one.id, two.id] as const;
		});
		await k.holding({ kind: "worker", session } as const, place, board, async (ref, ctx) => {
			await assert.rejects(ref.move!({ card: started, status: "done" }, ctx), /reaches Done by landing/);
			assert.equal((await ref.move!({ card: idle, status: "done" }, ctx)).status, "done");
		});
	});

	it("starts within capacity, queues when full, and stops or pauses", async () => {
		const ann = await k.person("Ann");
		const board = await k.thingIn(k.pi, "Board", {});
		await k.role(k.pi, board, { kind: "person", person: ann.person }, "editor");
		await k.holding(ann, k.pi, board, async (ref, ctx) => {
			await ref.configure!({ atOnce: 1 }, ctx);
			const first = await ref.create!({ title: "First" }, ctx);
			const second = await ref.create!({ title: "Second" }, ctx);
			const started = await ref.start!({ card: first.id }, ctx);
			assert.equal(started.status, "working");
			assert.equal(started.job?.step, "queued");
			const queued = await ref.start!({ card: second.id }, ctx);
			assert.equal(queued.autoStart, true);
			assert.equal(queued.status, "backlog");
			const stopped = await ref.stop!({ card: first.id }, ctx);
			assert.equal(stopped.job, null);
			assert.equal(stopped.progress, "Stopped");
			await ref.configure!({ paused: true }, ctx);
			await refused(ref.start!({ card: first.id }, ctx), "invalid");
		});
	});
});

describe("attachments", () => {
	it("carries a file in parts, lists it on the card, reads a part back and drops it", async () => {
		const ann = await k.person("Ann");
		const board = await k.thingIn(k.pi, "Board", {});
		await k.role(k.pi, board, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, board, async (ref, ctx) => {
			const made = await ref.create!({ title: "With a picture" }, ctx);
			const started = await ref.beginAttachment!(
				{ card: made.id, name: "shot.png", type: "image/png", size: 5, checksum: "abc" },
				ctx,
			);
			assert.equal(started.parts, 1);
			await ref.putAttachmentPart!(
				{ attachment: started.attachment, part: 0, data: Buffer.from("hello").toString("base64") },
				ctx,
			);
			const listed = await ref.attachments!({ card: made.id }, ctx);
			assert.equal(listed.length, 1);
			assert.equal(listed[0]?.name, "shot.png");
			assert.equal(listed[0]?.size, 5);
			const part = await ref.attachmentPart!({ attachment: started.attachment, part: 0 }, ctx);
			assert.equal(Buffer.from(part, "base64").toString(), "hello");
			await ref.dropAttachment!({ attachment: started.attachment }, ctx);
			assert.equal((await ref.attachments!({ card: made.id }, ctx)).length, 0);
		});
	});

	it("takes a comment with a file and no words, and refuses another card's file", async () => {
		const ann = await k.person("Ann");
		const board = await k.thingIn(k.pi, "Board", {});
		await k.role(k.pi, board, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, board, async (ref, ctx) => {
			const made = await ref.create!({ title: "With a picture" }, ctx);
			const other = await ref.create!({ title: "Another" }, ctx);
			const { attachment } = await ref.beginAttachment!(
				{ card: made.id, name: "shot.png", type: "image/png", size: 5, checksum: "abc" },
				ctx,
			);
			const said = await ref.comment!({ card: made.id, text: "", files: [attachment, attachment] }, ctx);
			assert.deepEqual(said.comments[0]?.files, [attachment]);
			await refused(ref.comment!({ card: other.id, text: "Look", files: [attachment] }, ctx), "invalid");
			await refused(ref.comment!({ card: made.id, text: " ", files: [] }, ctx), "invalid");
		});
	});

	it("refuses a part the file does not have", async () => {
		const ann = await k.person("Ann");
		const board = await k.thingIn(k.pi, "Board", {});
		await k.role(k.pi, board, { kind: "person", person: ann.person }, "participant");
		await k.holding(ann, k.pi, board, async (ref, ctx) => {
			const made = await ref.create!({ title: "Small" }, ctx);
			const started = await ref.beginAttachment!(
				{ card: made.id, name: "a.txt", type: "text/plain", size: 3, checksum: "x" },
				ctx,
			);
			await refused(
				ref.putAttachmentPart!({ attachment: started.attachment, part: 3, data: "AAAA" }, ctx),
				"invalid",
			);
		});
	});
});
