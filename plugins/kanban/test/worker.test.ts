// The board's tools on a session's worker: an agent script makes a board in its session, creates cards with a
// dependency, lists compact rows, comments and moves a card once its blocker is Done.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, SessionRequests } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

import type { BoardId, CardId } from "../contract.ts";
import { KanbanStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

function resultsText(): string {
	return h
		.results()
		.map((entry) => entry.text)
		.join("\n");
}

it("makes a board and cards from a script, lists them and moves a card after its blocker is Done", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const { board } = await tools.kanban__board__make({ name: "Sprint" }); ' +
						'const first = await tools.kanban__board__create({ board, title: "First card" }); ' +
						'const second = await tools.kanban__board__create({ board, title: "Second card", blockedBy: [first.id] }); ' +
						"const listed = await tools.kanban__board__cards({ board }); " +
						'const commented = await tools.kanban__board__comment({ board, card: second.id, text: "Ready when #1 is done." }); ' +
						'await tools.kanban__board__move({ board, card: first.id, status: "done" }); ' +
						'const moved = await tools.kanban__board__move({ board, card: second.id, status: "working" }); ' +
						"return { board, first: { number: first.number, status: first.status }, listed: listed.cards.length, " +
						"comment: commented.comments[0].text, moved: moved.status };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("The board is ready.")]),
	]);
	const result = await h.ask("Plan the work on a board.", context);
	assert.equal(result.status, "done");
	const text = resultsText();
	assert.match(text, /"listed": ?2/);
	assert.match(text, /"comment": ?"Ready when #1 is done\."/);
	assert.match(text, /"moved": ?"working"/);
});

it("refuses moving a blocked card inside a script with a reason the model can act on", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const { board } = await tools.kanban__board__make({ name: "Blocked" }); ' +
						'const first = await tools.kanban__board__create({ board, title: "First" }); ' +
						'const second = await tools.kanban__board__create({ board, title: "Second", blockedBy: [first.id] }); ' +
						'let error = ""; try { await tools.kanban__board__move({ board, card: second.id, status: "working" }); } ' +
						"catch (failure) { error = String(failure?.message ?? failure); } return { error };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("It is still blocked.")]),
	]);
	const result = await h.ask("Try moving the blocked card.", context);
	assert.equal(result.status, "done");
	assert.match(resultsText(), /blocked by #1/);
});

it("installs progress/block but refuses them when the session does not own the card", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const { board } = await tools.kanban__board__make({ name: "Ownership" }); ' +
						'const c = await tools.kanban__board__create({ board, title: "Not mine" }); ' +
						'let error = ""; try { await tools.kanban__board__progress({ board, card: c.id, text: "hi" }); } ' +
						"catch (failure) { error = String(failure?.message ?? failure); } return { error };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Ownership checked.")]),
	]);
	const result = await h.ask("Try reporting progress on an unowned card.", context);
	assert.equal(result.status, "done");
	assert.match(resultsText(), /own agent/);
});

it("proposes cards without making any, and asks a person to pick", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const { board } = await tools.kanban__board__make({ name: "Plan" }); ' +
						'const { request } = await tools.kanban__board__propose({ board, cards: [{ title: "One" }, { title: "Two" }] }); ' +
						"const { cards } = await tools.kanban__board__cards({ board }); " +
						"return { asked: request.length > 0, made: cards.length };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Proposed.")]),
	]);
	assert.equal((await h.ask("Break it down.", context)).status, "done");
	assert.match(resultsText(), /"asked":\s*true,\s*"made":\s*0/);
	const { rows } = await h.host.root(
		async (ctx) => (await ctx.get(SessionRequests, { session: h.session })).page({ closed: false, limit: 5 }, ctx),
		context,
	);
	assert.deepEqual(
		rows.map((row) => row.type),
		["kanban.proposal"],
	);
});

it("puts a note on a file's line as a comment a person reads", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const { board } = await tools.kanban__board__make({ name: "Notes" }); ' +
						'const card = await tools.kanban__board__create({ board, title: "With notes" }); ' +
						'await tools.kanban__board__note({ board, card: card.id, path: "src/app.ts", line: 12, text: "this leaks the key" }); ' +
						"const read = await tools.kanban__board__card({ board, card: card.id }); " +
						"return { text: read.comments[0].text };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Noted.")]),
	]);
	const result = await h.ask("Note what is wrong on line 12.", context);
	assert.equal(result.status, "done");
	assert.match(resultsText(), /src\/app\.ts:12 — this leaks the key/);
});

it("opens a picture and a text file people put on a card, and refuses what is neither", async () => {
	const script = (code: string) =>
		h.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Done.")]),
		]);
	script(
		'const { board } = await tools.kanban__board__make({ name: "Files" }); ' +
			'const card = await tools.kanban__board__create({ board, title: "With files" }); ' +
			'return "made " + board + " " + card.id;',
	);
	await h.ask("Make a board with a card.", context);
	const [, board, card] = /made (\S+?) ([\w-]+)/.exec(resultsText()) ?? [];
	assert.ok(board !== undefined && card !== undefined);

	const files: [string, string, Buffer][] = [
		// Its name and type say otherwise: what it starts as decides.
		["shot", "shot.bin", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])],
		["log", "run.log", Buffer.from("line one\nline two")],
		["zip", "all.png", Buffer.from([0x50, 0x4b, 3, 4, 0, 0])],
	];
	await t.host.root(async (root) => {
		const store = await root.get(KanbanStore, {});
		for (const [attachment, name, bytes] of files) {
			const at = { board: board as BoardId, attachment };
			await store.beginAttachment(
				{
					...at,
					card: card as CardId,
					name,
					type: "application/octet-stream",
					size: bytes.byteLength,
					checksum: "",
					parts: 1,
					max: 10,
					createdAt: 1 as never,
					author: { kind: "server", id: "", name: "" },
				},
				root,
			);
			await store.putAttachmentPart({ ...at, part: 0, data: bytes.toString("base64") }, root);
		}
	}, context);

	const at = `board: "${board}", card: "${card}"`;
	script(
		`const { files } = await tools.kanban__board__files({ ${at} }); ` +
			`const shot = await tools.kanban__board__file({ ${at}, file: "shot" }); ` +
			`const log = await tools.kanban__board__file({ ${at}, file: "log" }); ` +
			`let error = ""; try { await tools.kanban__board__file({ ${at}, file: "zip" }); } ` +
			"catch (failure) { error = String(failure?.message ?? failure); } " +
			"return { count: files.length, picture: shot.image.mimeType, bytes: shot.image.data, log: log.text, error };",
	);
	await h.ask("Look at the files.", context);
	const text = resultsText();
	assert.match(text, /"count": ?3/);
	assert.match(text, /"picture": ?"image\/png"/);
	assert.ok(text.includes(files[0]![2].toString("base64")));
	assert.match(text, /line one\\nline two/);
	assert.match(text, /neither a picture nor text/);
});
