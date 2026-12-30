// The session names plugin on a session's worker: it asks the session's own model for a title and has the server give
// it to the session. It tries as the first message goes out, so a long run has its name from the start, and again once
// a run ended, when the first message didn't say what the session is about ("continue") or the model failed. It never
// holds the agent up: each try runs beside the conversation, and a failure leaves the name as it was.
//
// Nothing is stored. Whether a session still needs a name is read from its name: exactly what Pi Roam makes of the
// first message (`firstMessageName`). So a session from before this plugin gets its name at its next message.

import {
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	defineFacet,
	isChordError,
	reportError,
} from "@earendil-works/pi-roam/v1";
import { conversationKey, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import {
	type Conversation,
	type ConversationId,
	defineExtension,
	type EntryRecord,
	GenerationTask,
	hook,
	type Models,
	recordUsage,
	WorkerBusy,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { SessionNaming } from "./own.ts";
import { sessionNamesPlugin } from "./plugin.ts";
import { firstMessageName, type Said, titleExcerpt, titleFrom, titleInstructions } from "./title.ts";

/** How long the model gets for one title. */
const TITLE_MS = 60_000;

/** The most tokens of one title: room for a model that always thinks first. */
const TITLE_TOKENS = 2_000;

/** How many titles a worker asks for before it leaves the session's name alone. */
const MAX_ASKS = 4;

/** How many entries one read takes, and how many of the newest are looked at. */
const PAGE = 20;
const NEWEST = 40;

/** How many of the newest messages the model reads beside the first. */
const NEWEST_ASKED = 2;

export default defineFacet((host) => {
	contribute(host, sessionNamesPlugin.id("naming"), (self) => {
		const { session } = self.registry(WorkerRuntime).value;
		const harness = self.registry(SessionHarness);
		const settings = self.registry(SessionSettings);
		const naming = self.get(SessionNaming, { session });
		const busy = self.writable(0);
		self.contribute(WorkerBusy, busy);
		/** Aborted once this object ends (a reload, the worker's stop): a try under way stops. */
		const ending = new AbortController();
		self.open(
			async () => ending,
			async () => ending.abort(),
		);
		/** Whether the session has its name: from the model, or from someone. */
		let named = false;
		let asks = 0;
		/** The try under way: the next one waits for it. */
		let last: Promise<void> = Promise.resolve();

		const attempt = async (open: OpenHarness, id: ConversationId, models: Models, ended: boolean) => {
			const conversation = await open.durable.conversation(id, BACKGROUND_CONTEXT);
			if (conversation === undefined) return;
			const said = await saidIn(conversation, BACKGROUND_CONTEXT);
			const from = firstMessageName(said.asked[0] ?? "");
			// Nothing said (an image alone): the session kept its stand-in name, which can't be told from a chosen one.
			if (from === "") return;
			const still = await naming.named({ name: from, wait: !ended }, BACKGROUND_CONTEXT);
			if (!still) {
				// Once a run ended, Pi Roam's own naming is long done: another name is someone's choice.
				named = ended;
				return;
			}
			const chosen = (await conversation.agent(BACKGROUND_CONTEXT)).model;
			const model = chosen === undefined ? undefined : models.getModel(chosen.provider, chosen.modelId);
			if (model === undefined) return;
			asks += 1;
			const answer = await models.completeSimple(
				model,
				{
					systemPrompt: titleInstructions(!ended),
					messages: [{ role: "user", content: titleExcerpt(said), timestamp: Date.now() }],
				},
				{
					maxTokens: Math.min(TITLE_TOKENS, model.maxTokens),
					// A request of its own: it leaves the conversation's cache and continuation alone.
					cacheRetention: "none",
					disableContinuation: true,
					signal: AbortSignal.any([ending.signal, AbortSignal.timeout(TITLE_MS)]),
				},
			);
			// Charged whatever it answered, so it counts in the session's usage.
			await open.durable.commit(
				(tx) => recordUsage(tx, id, "models", `${answer.provider}/${answer.model}`, answer.usage),
				BACKGROUND_CONTEXT,
			);
			if (answer.stopReason === "error" || answer.stopReason === "aborted")
				throw new Error(answer.errorMessage ?? `the model's answer: ${answer.stopReason}`);
			const to = titleFrom(textOf(answer.content));
			if (to === undefined) return;
			await naming.rename({ from, to }, BACKGROUND_CONTEXT);
			named = true;
		};

		/** Tries once, reporting a failure: the next message tries again. */
		const tried = async (id: ConversationId, models: Models, ended: boolean) => {
			const open = harness.value;
			if (named || asks >= MAX_ASKS || open === undefined || open.closing) return;
			try {
				await attempt(open, id, models, ended);
			} catch (error) {
				if (!ending.signal.aborted && !open.closing && !isEnd(error))
					reportError("session-names: naming the session", error, BACKGROUND_CONTEXT);
			}
		};

		/** Tries beside the conversation, after the try under way; only for the main conversation, not a subagent's. */
		const start = (id: ConversationId, models: Models, ended: boolean) => {
			try {
				const now = settings.value;
				if (named || now?.known !== true || now.main !== conversationKey(id)) return;
				busy.set(busy.value + 1);
			} catch (error) {
				// A run that ends as the worker stops.
				if (isEnd(error)) return;
				throw error;
			}
			last = last
				.then(() => tried(id, models, ended))
				.then(() => busy.set(busy.value - 1))
				.catch((error) => {
					if (!isEnd(error)) reportError("session-names: naming the session", error, BACKGROUND_CONTEXT);
				});
		};

		self.contribute(HarnessPlugins, [
			defineExtension({
				name: sessionNamesPlugin.id("session"),
				hooks: [
					hook(GenerationTask, {
						beforeRequest: ({ messages }, api) => {
							// A run's first request ends with what was said; the later ones with tool results.
							if (messages.at(-1)?.role === "user") start(api.conversationId, api.models, false);
							return undefined;
						},
						onRunEnd: (end, api) => {
							if (end.kind === "answered") start(api.conversationId, api.models, true);
						},
					}),
				],
			}),
		]);
	});
});

/** Whether `error` only says that this object or its link to the server ended (a reload, the worker's stop). */
function isEnd(error: unknown): boolean {
	return isChordError(error, "released") || isChordError(error, "unavailable");
}

/** What was said in `conversation`: its first message, its newest ones and its newest answer. */
async function saidIn(conversation: Conversation, context: Context): Promise<Said> {
	const first = await firstInput(conversation, context);
	if (first === undefined) return { asked: [], answered: "" };
	const newest = (await conversation.entries({ order: "descending" }, NEWEST, undefined, context)).items;
	const asked = newest
		.filter((entry) => entry.id !== first.id && inputAuthor(entry) !== undefined)
		.map(saidOf)
		.filter((text) => text !== "")
		.slice(0, NEWEST_ASKED)
		.reverse();
	const answered = newest.map(answerOf).find((text) => text !== "") ?? "";
	return { asked: [saidOf(first), ...asked], answered };
}

/** `conversation`'s first input, whoever sent it: what Pi Roam names a session from. */
async function firstInput(conversation: Conversation, context: Context): Promise<EntryRecord | undefined> {
	let cursor: Parameters<Conversation["entries"]>[2];
	do {
		const page = await conversation.entries({ order: "ascending" }, PAGE, cursor, context);
		const found = page.items.find((entry) => inputAuthor(entry) !== undefined);
		if (found !== undefined) return found;
		cursor = page.next;
	} while (cursor !== undefined);
	return undefined;
}

/** Input `entry`'s said text, as Pi Roam's own naming reads it. */
function saidOf(entry: EntryRecord): string {
	const content = entry.model?.[0]?.content;
	if (content === undefined || typeof content === "string") return "";
	return saidParts<{ readonly type: string; readonly text?: string }>(content, entry)[0]?.text ?? "";
}

/** The text of the agent's answer in `entry` (`""`: it is none). */
function answerOf(entry: EntryRecord): string {
	const message = entry.model?.[0];
	return message?.role === "assistant" ? textOf(message.content) : "";
}

/** The text blocks of `content`, joined. */
function textOf(content: readonly { readonly type: string; readonly text?: string }[]): string {
	return content
		.map((block) => (block.type === "text" ? (block.text ?? "") : ""))
		.join("\n")
		.trim();
}
