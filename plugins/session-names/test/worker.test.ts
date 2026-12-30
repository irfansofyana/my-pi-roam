// The session names plugin on a session's worker: the model's title replaces the first message's name, a vague first
// message waits for the answer, a name someone chose stays, and a failing model leaves everything as it was.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { SessionNaming } from "../own.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
/** What the model was asked for titles: the excerpts, in order. */
let excerpts: string[];
beforeEach(async () => {
	excerpts = [];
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

/** Reads or follows the session's workspace as the server. */
function onSession<T>(use: (name: () => string, setName: (name: string) => Promise<unknown>) => Promise<T>) {
	return t.host.root(async (ctx) => {
		const ref = await ctx.get(Workspace, { workspace: h.workspace });
		return use(
			() => ref.info.value.name,
			(name) => withTicks(ref, "rename")!.setName({ name }, ctx),
		);
	}, context);
}

const nameNow = () => onSession(async (name) => name());
const setName = (to: string) => onSession((_name, set) => set(to));

/** Waits until the session is named `wanted`. */
function namedNow(wanted: string) {
	return t.host.root(async (ctx) => {
		const ref = await ctx.get(Workspace, { workspace: h.workspace });
		await until(ref.info, (info) => info.name === wanted, ctx);
	}, context);
}

/** The model answers `count` requests: a title request with the next of `titles`, the agent's with `answer`. */
function model(titles: readonly (string | Error)[], answer: string, count: number) {
	const left = [...titles];
	h.respond(
		Array.from({ length: count }, () => (asked: { readonly messages: readonly unknown[] }) => {
			const text = JSON.stringify(asked.messages);
			if (!text.includes("You name chat sessions")) return fauxAssistantMessage([fauxText(answer)]);
			excerpts.push(text);
			const title = left.shift();
			if (title === undefined || title instanceof Error)
				return fauxAssistantMessage([], { stopReason: "error", errorMessage: title?.message ?? "no title left" });
			return fauxAssistantMessage([fauxText(title)]);
		}),
	);
}

it("names a session by what it is about, once", async () => {
	const first = "tolong dong cek kenapa tombol bayar di halaman checkout suka ga jalan";
	await setName(first);
	model(['"Tombol bayar checkout macet."'], "Sudah saya cek.", 6);
	assert.equal((await h.ask(first, context)).status, "done");
	await namedNow("Tombol bayar checkout macet");
	assert.equal((await h.ask("oke, lanjut ke footer", context)).status, "done");
	assert.equal(excerpts.length, 1, "a named session is left alone");
	assert.equal(await nameNow(), "Tombol bayar checkout macet");
});

it("waits for the answer when the first message doesn't say what it is about", async () => {
	await setName("lanjut");
	model(["NONE", "Rounding per cart line"], "The cart now rounds per line.", 6);
	assert.equal((await h.ask("lanjut", context)).status, "done");
	await namedNow("Rounding per cart line");
	assert.equal(excerpts.length, 2);
	assert.match(excerpts[1]!, /rounds per line/, "the second try reads the agent's answer");
});

it("leaves a name someone chose, without asking the model", async () => {
	await setName("Checkout sprint");
	model(["Something else"], "Done.", 6);
	assert.equal((await h.ask("fix the pay button", context)).status, "done");
	assert.equal((await h.ask("and the footer", context)).status, "done");
	assert.equal(excerpts.length, 0);
	assert.equal(await nameNow(), "Checkout sprint");
});

it("answers the person all the same when the title fails, and tries again", async () => {
	await setName("fix the pay button");
	model([new Error("overloaded"), "Broken pay button"], "Done.", 6);
	assert.equal((await h.ask("fix the pay button", context)).status, "done");
	await namedNow("Broken pay button");
	assert.equal(excerpts.length, 2);
});

it("keeps a rename that lands while the model thinks, and lets only the session's worker in", async () => {
	await setName("Renamed meanwhile");
	const done = await h.host.root(
		async (ctx) =>
			(await ctx.get(SessionNaming, { session: h.session })).rename({ from: "fix it", to: "A title" }, ctx),
		context,
	);
	assert.equal(done, false);
	assert.equal(await nameNow(), "Renamed meanwhile");
	await assert.rejects(
		t.host.root(
			async (ctx) =>
				(await ctx.get(SessionNaming, { session: h.session })).rename({ from: "Renamed meanwhile", to: "X" }, ctx),
			context,
		),
	);
	assert.equal(await nameNow(), "Renamed meanwhile");
});
