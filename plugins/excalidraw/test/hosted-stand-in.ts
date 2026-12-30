// A stand-in for the hosted Excalidraw server, in the place of `fetch` for its address: it answers as the real one was
// seen to (server-sent events, a checkpoint per drawing, refusals as `isError` texts), and its app speaks the same
// protocol as Excalidraw's without drawing: it tells the page what it was given, asks for the whole window at the first
// press and saves a change at the next.

import { HOSTED_URL } from "../hosted.ts";

type Fields = Record<string, unknown>;

/** The stand-in's app. `notifications/message` carries what it was given, for a test to read. */
const APP = `<!doctype html><html><body style="margin:0;height:100vh;background:#eef">app<script>
const post = (message) => parent.postMessage({ jsonrpc: "2.0", ...message }, "*");
const say = (data) => post({ method: "notifications/message", params: { level: "info", data } });
let mode = "inline", drawing, elements = [];
addEventListener("message", ({ data }) => {
	const params = data.params ?? {};
	if (data.id === 1) { post({ method: "ui/notifications/initialized" }); say({ loaded: true }); }
	if (data.method === "ui/notifications/tool-input-partial") say({ partial: params.arguments.elements.length });
	if (data.method === "ui/notifications/tool-input") { elements = JSON.parse(params.arguments.elements); say({ whole: elements.map((one) => one.id ?? one.type) }); }
	if (data.method === "ui/notifications/tool-result") { drawing = params.structuredContent.checkpointId; say({ drawing }); }
	if (data.method === "ui/notifications/host-context-changed") { mode = params.displayMode; say({ mode, height: params.containerDimensions.height }); }
	if (data.id === 3) say({ saved: data.result });
	if (data.id === 4) say({ refused: data.result });
});
addEventListener("click", (event) => {
	if (mode === "inline") { post({ id: 2, method: "ui/request-display-mode", params: { mode: "fullscreen" } }); return; }
	const all = [...elements.filter((one) => one.type !== "cameraUpdate"), { type: "rectangle", id: "mine", x: 10, y: 10, width: 50, height: 40 }];
	post({ id: 3, method: "tools/call", params: { name: "save_checkpoint", arguments: { id: drawing, data: JSON.stringify({ elements: all }) } } });
	post({ id: 4, method: "tools/call", params: { name: "create_view", arguments: { elements: "[]" } } });
	post({ id: 5, method: "ui/update-model-context", params: { content: [{ type: "text", text: "Added: rectangle mine" }] } });
	post({ id: 6, method: "ui/open-link", params: { url: "https://excalidraw.com/#json=abc" } });
});
post({ id: 1, method: "ui/initialize", params: { protocolVersion: "2026-01-26" } });
</script></body></html>`;

/** What the stand-in was asked, and the drawings it holds. */
export type StandIn = {
	readonly calls: { readonly name: string; readonly args: Fields }[];
	readonly checkpoints: Map<string, readonly Fields[]>;
	/** Answers every request so while set: the server is down, or answers nonsense. */
	broken: (() => Response) | undefined;
	restore(): void;
};

/** Puts the stand-in in the place of the hosted server until `restore`. */
export function standIn(): StandIn {
	const real = globalThis.fetch;
	const calls: StandIn["calls"] = [];
	const checkpoints: StandIn["checkpoints"] = new Map();
	const text = (words: string, more: Fields = {}) => ({ content: [{ type: "text", text: words }], ...more });
	const refusal = (words: string) => text(words, { isError: true });

	const tool = (name: string, args: Fields): Fields => {
		calls.push({ name, args });
		if (name === "read_me") return text("# Elements\nCall read_me once, then create_view.");
		if (name === "save_checkpoint") {
			checkpoints.set(String(args.id), (JSON.parse(String(args.data)) as { elements: Fields[] }).elements);
			return text("ok");
		}
		if (name === "read_checkpoint") {
			const elements = checkpoints.get(String(args.id));
			return text(elements === undefined ? "" : JSON.stringify({ elements }));
		}
		if (name === "export_to_excalidraw") return text("https://excalidraw.com/#json=abc,def");
		const given = JSON.parse(String(args.elements)) as Fields[];
		const from = given.find((one) => one.type === "restoreCheckpoint");
		const base = from === undefined ? [] : checkpoints.get(String(from.id));
		if (base === undefined) return refusal(`Checkpoint "${String(from?.id)}" not found`);
		const gone = given.flatMap((one) => (one.type === "delete" ? String(one.ids).split(",") : []));
		const added = given.filter((one) => one.type !== "restoreCheckpoint" && one.type !== "delete");
		const id = `drawing${checkpoints.size + 1}`;
		checkpoints.set(id, [...base.filter((one) => !gone.includes(String(one.id))), ...added]);
		return text(`Diagram displayed! Checkpoint id: "${id}".`, { structuredContent: { checkpointId: id } });
	};

	const stand: StandIn = {
		calls,
		checkpoints,
		broken: undefined,
		restore: () => {
			globalThis.fetch = real;
		},
	};
	globalThis.fetch = async (input, init) => {
		if (String(input) !== HOSTED_URL) return real(input, init);
		if (stand.broken !== undefined) return stand.broken();
		const { method, params } = JSON.parse(String(init?.body)) as { method: string; params: Fields };
		const result =
			method === "resources/read"
				? {
						contents: [
							{
								uri: params.uri,
								mimeType: "text/html;profile=mcp-app",
								text: APP,
								_meta: {
									ui: {
										csp: {
											connectDomains: ["https://esm.sh"],
											resourceDomains: ["https://esm.sh", "* data:"],
										},
									},
								},
							},
						],
					}
				: tool(String(params.name), params.arguments as Fields);
		const body = `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: 1, result })}\n\n`;
		return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
	};
	return stand;
}
