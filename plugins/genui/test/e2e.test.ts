// A form on a real server with a real session worker and a model whose script asks it: the call waits, its card in the
// conversation, until the person sends it (the answer is the call's result), skips it, or stops the agent (the form is
// taken back); also over a restart of the server.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type JsonObject,
	type PiRoamPrincipal,
	Request,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { AgentConversation, AgentKind, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const FORM: JsonObject = {
	title: "Deploy setup",
	fields: [
		{ id: "where", label: "Where to?", kind: "choice", options: [{ label: "Staging" }, { label: "Live" }] },
		{ id: "why", label: "Reason", kind: "text", optional: true },
	],
};
const ANSWER = { values: [{ id: "where", value: "Staging" }], note: "Not before noon" };

let t: TestServer;
let owner: PagePerson;
let session: SessionId;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	const things = await thingsStore(t.host, context);
	const script = [callAnswer("ask_form", FORM), "Done."];
	const provider = await testModelProvider(t, { workspace: things.pi, by: owner, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const by = { kind: "person", person: owner.person } as const;
	session = sessionOf(
		await things.makeWorkspace(
			{ kind: SessionWorkspace.name, workspace: things.pi, name: "Deploy", input: { model }, by },
			context,
		),
	);
	await as(async (ctx) => {
		const feed = await conversation(ctx);
		await withTicks(feed, "send")!.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
});
afterEach(async () => {
	await t?.close(context);
});

it("answers the call with what the person sent, and posts nothing else", async () => {
	const request = await asked();
	await as(async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: ANSWER }, ctx));
	const view = await answered();
	assert.match(
		result(view),
		/- Where to\? \(where\): Staging\n- Reason \(why\): left empty\nThey added: Not before noon/,
	);
	assert.ok(!view.entries.some((entry) => entry.kind === "pi.things.request-status"));
});

it("refuses an answer the form doesn't take, and stays open", async () => {
	const request = await asked();
	const wrong = { values: [{ id: "where", value: "Mars" }] };
	await assert.rejects(
		as(async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: wrong }, ctx)),
		/doesn't take that answer/,
	);
	assert.equal(await asked(), request);
});

it("still waits after the server restarted, and asks once", async () => {
	const request = await asked();
	t = await t.restart(context);
	assert.equal(await asked(), request);
	await as(async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: ANSWER }, ctx));
	assert.match(result(await answered()), /Staging/);
});

it("tells the agent when the person skipped it", async () => {
	const request = await asked();
	await as(async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
	assert.match(result(await answered()), /skipped the form/);
});

it("takes the form back when the agent is stopped", async () => {
	await asked();
	await t.host.root(async (ctx) => (await ctx.get(SessionControl, { session })).stop({}, ctx), context);
	await as(async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		const watching = await inbox.revision.watch(ctx);
		try {
			while ((await inbox.count({}, ctx)) > 0) {
				const now = inbox.revision.value;
				await until(inbox.revision, (next) => next !== now, within("the form gone from the Inbox", ctx));
			}
		} finally {
			await watching.stop();
		}
	});
});

/** The form's request, once it is in the owner's Inbox. */
function asked() {
	return as(async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		const watching = await inbox.revision.watch(ctx);
		try {
			for (;;) {
				const now = inbox.revision.value;
				const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
				if (row !== undefined) return row.request;
				await until(inbox.revision, (next) => next !== now, within("the form", ctx));
			}
		} finally {
			await watching.stop();
		}
	});
}

/** The conversation's window once the agent said its last word. */
function answered(): Promise<ConversationView> {
	const done = (view: ConversationView | null) =>
		view?.entries.some((entry) => entry.kind === "pi.assistant" && textOf(entry) === "Done.") ?? false;
	return as(async (ctx) => {
		const read = withTicks(await conversation(ctx), "read")!;
		return (await until(read.view, (view) => done(view as ConversationView | null), within("the answer", ctx)))!;
	}) as Promise<ConversationView>;
}

/** The session's main conversation, as the caller of `ctx` holds it. */
async function conversation(ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

/** The text of the window's one tool result. */
function result(view: ConversationView): string {
	const entry = view.entries.find((each) => each.kind === "pi.tool-result");
	return entry === undefined ? "" : textOf(entry);
}

/** An entry's text, as the model has it. */
function textOf(entry: EntryRecord): string {
	const content = entry.model?.[0]?.content ?? [];
	if (typeof content === "string") return content;
	return content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** Runs `fn` as the machine's owner. */
async function as<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(owner, context)).root(fn, context);
}
