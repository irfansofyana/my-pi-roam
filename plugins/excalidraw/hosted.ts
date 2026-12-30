// Calls to the hosted Excalidraw MCP server (`https://mcp.excalidraw.com/mcp`): its tools and its app's page. It answers
// each request by itself, without a session, as JSON or as one server-sent event. What it answers is outside data: each
// answer has a time limit and a size limit, and its shape is checked before it is used.

/** The hosted server. */
export const HOSTED_URL = "https://mcp.excalidraw.com/mcp";

/** The app's page, as the server names it. */
const APP_URI = "ui://excalidraw/mcp-app.html";

/** How long one request may take. */
const TIMEOUT_MS = 30_000;

/** The largest answer read: the app's page is half a megabyte, a drawing at most a few. */
const ANSWER_MAX = 8 * 1024 * 1024;

/** How long the app's page is kept before it is asked for again. */
const APP_KEPT_MS = 60 * 60 * 1000;

/** Why the hosted server gave no answer that can be used. */
export class HostedFailure extends Error {}

/** What a tool of the server answered. */
export type ToolAnswer = {
	readonly text: string;
	readonly failed: boolean;
	readonly structured: Readonly<Record<string, unknown>>;
};

/** The app's page and the hosts it says it loads from. */
export type AppPage = {
	readonly html: string;
	readonly connect: readonly string[];
	readonly resources: readonly string[];
};

type Fields = Readonly<Record<string, unknown>>;

const fieldsOf = (value: unknown): Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : {};

/** Calls the server's tool `name`. */
export async function hostedTool(name: string, args: Fields, signal?: AbortSignal): Promise<ToolAnswer> {
	const result = await ask("tools/call", { name, arguments: args }, signal);
	const content = Array.isArray(result.content) ? result.content : [];
	const text = content
		.map((part) => fieldsOf(part))
		.flatMap((part) => (part.type === "text" && typeof part.text === "string" ? [part.text] : []))
		.join("\n");
	return { text, failed: result.isError === true, structured: fieldsOf(result.structuredContent) };
}

let kept: { readonly at: number; readonly page: Promise<AppPage> } | undefined;

/** The app's page, asked for once an hour; the one before stays in use while the server doesn't answer. */
export async function appPage(now: number = Date.now()): Promise<AppPage> {
	const before = kept;
	if (before !== undefined && now - before.at < APP_KEPT_MS) return before.page;
	const page = readApp();
	const asked = { at: now, page };
	kept = asked;
	try {
		return await page;
	} catch (error) {
		if (kept === asked) kept = before;
		if (before !== undefined) return before.page;
		throw error;
	}
}

async function readApp(): Promise<AppPage> {
	const { contents } = await ask("resources/read", { uri: APP_URI });
	const page = fieldsOf(Array.isArray(contents) ? contents[0] : undefined);
	if (typeof page.text !== "string" || !String(page.mimeType).startsWith("text/html"))
		throw new HostedFailure("Excalidraw's server gave no page for its app");
	const csp = fieldsOf(fieldsOf(fieldsOf(page._meta).ui).csp);
	return { html: page.text, connect: hosts(csp.connectDomains), resources: hosts(csp.resourceDomains) };
}

/** The `https` origins in `value`: they go into the frame's policy, so nothing else may. */
export function hosts(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.filter(
		(one) => typeof one === "string" && /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?$/i.test(one),
	);
}

/** One request; the `result` of its answer. */
async function ask(method: string, params: Fields, signal?: AbortSignal): Promise<Fields> {
	const limit = AbortSignal.timeout(TIMEOUT_MS);
	let status: number;
	let body: string;
	try {
		const response = await fetch(HOSTED_URL, {
			method: "POST",
			headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
			signal: signal === undefined ? limit : AbortSignal.any([signal, limit]),
		});
		status = response.status;
		body = await textOf(response);
	} catch (error) {
		if (error instanceof HostedFailure || signal?.aborted) throw error;
		throw new HostedFailure(
			limit.aborted ? "Excalidraw's server took too long to answer" : "Excalidraw's server can't be reached",
		);
	}
	if (status !== 200) throw new HostedFailure(`Excalidraw's server answered with status ${status}`);
	const answer = answerIn(body);
	if (answer === undefined) throw new HostedFailure("Excalidraw's server gave an answer that can't be read");
	const { message } = fieldsOf(answer.error);
	if (answer.error !== undefined)
		throw new HostedFailure(`Excalidraw's server refused: ${String(message ?? "no reason given").slice(0, 300)}`);
	return fieldsOf(answer.result);
}

/** The answer in `body`: the JSON itself, or the event that holds one. */
export function answerIn(body: string): Fields | undefined {
	const texts = /^\s*\{/.test(body)
		? [body]
		: body.split(/\r?\n\r?\n/).map((event) =>
				event
					.split(/\r?\n/)
					.flatMap((line) => (line.startsWith("data:") ? [line.slice(5).replace(/^ /, "")] : []))
					.join("\n"),
			);
	for (const text of texts) {
		if (text === "") continue;
		try {
			const answer = fieldsOf(JSON.parse(text));
			if (answer.result !== undefined || answer.error !== undefined) return answer;
		} catch {
			// Not JSON: another event may be.
		}
	}
	return undefined;
}

/** The body as text, refused past `ANSWER_MAX`. */
async function textOf(response: Response): Promise<string> {
	const decoder = new TextDecoder();
	let text = "";
	let size = 0;
	for await (const chunk of response.body ?? []) {
		size += chunk.byteLength;
		if (size > ANSWER_MAX) throw new HostedFailure("Excalidraw's server answered with too much");
		text += decoder.decode(chunk, { stream: true });
	}
	return text + decoder.decode();
}
