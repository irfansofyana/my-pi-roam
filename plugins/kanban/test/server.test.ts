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
