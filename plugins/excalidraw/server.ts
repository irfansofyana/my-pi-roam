// The Excalidraw plugin on the server: a session's drawings (`excalidraw.drawings`), the tools' switch, and the route
// that serves the hosted server's app into its frame. A drawing is made by the hosted server, which merges it with the
// drawing it starts from; what it answers is kept here, and so is what a person changes in it.

import {
	allow,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	reportError,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { Http, type HttpResponse, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { AppAddress, DrawingsKind, ELEMENTS_MAX, EXCALIDRAW_SWITCHES, ExcalidrawToolsKind } from "./contract.ts";
import { elementsIn, startsFrom } from "./elements.ts";
import { FRAME_PATH, frameHeaders } from "./frame.ts";
import { appPage, HostedFailure, hostedTool, type ToolAnswer } from "./hosted.ts";
import { messages } from "./messages.ts";
import { excalidrawPlugin } from "./plugin.ts";
import { DrawingsStore, serveStore } from "./store.ts";

/** The tools kind's switches: the tools off. */
const Switches = excalidrawPlugin.thingValue(ExcalidrawToolsKind, "switches", switchesValue(EXCALIDRAW_SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, ExcalidrawToolsKind, EXCALIDRAW_SWITCHES, Switches);
	serveStore(host);
	serveFrame(host);
	host.serve(
		AppAddress,
		() => ({
			next: async (_args, ctx) => {
				const { principal } = ctx;
				if (principal?.kind !== "person" || principal.signIn === undefined)
					throw forbidden("excalidraw: showing a drawing needs a person's sign-in", {
						message: messages.message("noSignIn"),
					});
				return await (await ctx.get(SignIns, {})).urlToken({ signIn: principal.signIn, path: FRAME_PATH }, ctx);
			},
		}),
		{ admit: (_params, principal) => constant(principal?.kind === "person" ? allow({}) : deny("people only")) },
	);
	thingServer(host, DrawingsKind, {
		implement: ({ thing, self }) => {
			const store = self.get(DrawingsStore, {});
			return {
				guide: async () => (await hosted("read_me", {})).text,
				drawing: async ({ id, call }, ctx) => {
					if (id !== undefined) return store.byId({ thing, id }, ctx);
					return call === undefined ? null : store.byCall({ thing, call }, ctx);
				},
				draw: async ({ elements, call }, ctx) => {
					const drawn = elementsIn(elements);
					if (drawn === undefined)
						throw invalid("args", "excalidraw: `elements` must be the JSON text of an array of elements");
					const from = startsFrom(drawn);
					const base = from === undefined ? null : await store.byId({ thing, id: from }, ctx);
					// Our copy has the person's changes, and the hosted server may have dropped its own.
					if (base !== null)
						await hosted("save_checkpoint", { id: base.id, data: `{"elements":${base.elements}}` });
					const answer = await hosted("create_view", { elements });
					const id = answer.structured.checkpointId;
					if (typeof id !== "string")
						throw invalid("args", "excalidraw: Excalidraw's server gave the drawing no id");
					await store.add({ thing, id, call, elements: await whole(id, elements, from !== undefined) }, ctx);
					const tip = /^Tip: .*/m.exec(answer.text)?.[0];
					return { id, ...(tip === undefined ? {} : { tip }) };
				},
				save: async ({ id, elements }, ctx) => {
					if (elementsIn(elements) === undefined) throw invalid("args", "excalidraw: these are no elements");
					if (!(await store.save({ thing, id, elements }, ctx)))
						throw invalid("args", `excalidraw: there is no drawing ${id} here`);
					return null;
				},
				note: ({ id, view, text }, ctx) => store.note({ thing, id, view, text }, ctx),
				share: async ({ json }) => {
					const { text } = await hosted("export_to_excalidraw", { json });
					if (!/^https:\/\/excalidraw\.com\/\S*$/.test(text))
						throw invalid("args", "excalidraw: Excalidraw's server gave no address for the drawing");
					return { url: text };
				},
			};
		},
		/** Its drawings go with it. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(DrawingsStore, {})).clear({ thing }, ctx);
		},
	});
});

/** Calls the hosted server's tool `name`; its refusal, or that it can't be reached, as a refusal of the call. */
async function hosted(name: string, args: Readonly<Record<string, string>>): Promise<ToolAnswer> {
	let answer: ToolAnswer;
	try {
		answer = await hostedTool(name, args);
	} catch (error) {
		if (error instanceof HostedFailure) throw invalid("args", `excalidraw: ${error.message}`);
		throw error;
	}
	if (answer.failed) throw invalid("args", `excalidraw: ${answer.text.slice(0, 1_000)}`);
	return answer;
}

/** The whole of new drawing `id`: `elements` as they were given, or merged with the drawing they started from. */
async function whole(id: string, elements: string, merged: boolean): Promise<string> {
	if (!merged) return elements;
	const { text } = await hosted("read_checkpoint", { id });
	const kept = /^\s*\{/.test(text) ? (JSON.parse(text) as { readonly elements?: unknown }).elements : undefined;
	const all = JSON.stringify(kept ?? null);
	if (elementsIn(all) === undefined || all.length > ELEMENTS_MAX)
		throw invalid("args", "excalidraw: the changed drawing could not be read back; draw it again from scratch");
	return all;
}

/** Serves the app into its frame. */
function serveFrame(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, excalidrawPlugin.id("frame"), (self) => {
		self.contribute(Http, {
			csp: { "frame-src": ["'self'"] },
			routes: {
				[`GET ${FRAME_PATH}`]: {
					handler: async (request, ctx: Ctx): Promise<HttpResponse> => {
						try {
							const page = await appPage();
							return { kind: "html", body: page.html, headers: frameHeaders(page, request.framer) };
						} catch (error) {
							reportError("excalidraw: the app's page could not be read", error, ctx);
							return { kind: "error", status: 502 };
						}
					},
				},
			},
		});
	});
}
