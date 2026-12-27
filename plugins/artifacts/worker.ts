// The Artifacts plugin on a session's worker: the page kind's tools behind code mode (`make`, `read`, `write`,
// `revisions`, `publish`, `unpublish`, through `thingTools`) and the short prompt section that says when a page is
// worth making. A save from a tool is the same write a person's edit makes, so a stale `expectedVersion` refuses it.

import { arr, bool, defineFacet, int, obj, opt, str, ThingsList, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	thingHarness,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { PageId, PageKind, PageSource, RevisionRows, SharePin } from "./contract.ts";

/** Where a page's id comes from, as the tools' descriptions say it. */
const PAGE_FROM = "`page` from `pi__things__workspace__things` (a row's `thing`) or a make's answer";

/**
 * What the prompt section tells the agent: when an answer is a page, and how to keep one lean. Plain English, never
 * messages. The 15-line bar and the lean rule follow Claude's documented artifact rules.
 */
export const PAGE_GUIDE =
	"Artifact pages: when a deliverable is page-shaped, a dashboard, a report, a tracker or a small interactive tool, " +
	"stands on its own, and is roughly 15 lines or more of HTML, call `artifacts__page__make` instead of writing the " +
	"markup into the transcript. The person opens it beside the chat, edits it in place, and shares it. Keep a page " +
	"lean: CSS and SVG before images, no embedded photos, and data summarized rather than inlined, because a styled " +
	"page costs output tokens like any other answer. To change a page, `write` its whole source, passing " +
	"`expectedVersion` from your last read so a person's edit is never overwritten. Use `publish` only when the person " +
	"asks for a link.";

export default defineFacet((_host, self) => {
	thingTools(self, PageKind, {
		description: "Artifact pages: HTML pages the agents and people make, edited in place and opened beside the chat.",
		tools: ({ here }) => [make(here), list(here), read(), write(), revisions(), restore(), publish(), unpublish()],
	});
	thingHarness(self, PageKind, () => ({
		description: "Artifacts: pages the agents make, opened beside the chat, edited in place, shared through the Pi.",
		instructions: PAGE_GUIDE,
		tools: [],
	}));
});

/** `artifacts__page__make`: makes a page, starting from `source`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			"Makes an artifact page thing, starting from `source` (left out: empty), in your session, or in a place " +
			`(${WORKSPACE_FROM}). Answers \`{ page }\`. ${MAKER_NOTE}`,
		parameters: obj({
			workspace: opt(WorkspaceId),
			name: str({ min: 1, max: 200 }),
			source: opt(PageSource),
		}),
		structuredOutputSchema: obj({ page: PageId }),
		execute: async ({ workspace, name, ...input }, _api, context) =>
			answered({
				page: await chord((ctx) => makeAsAgents(here, workspace, PageKind, { name, input }, ctx), context),
			}),
	});
}

/** `artifacts__page__list`: the pages the agent can read here and above, with their id and name. */
function list(here: SessionObjects["here"]) {
	return defineTool({
		name: "list",
		description:
			"Lists the artifact pages you can read in your session's place and above it, with their `page` id and name. " +
			"Answers `{ pages }`.",
		parameters: obj({}),
		structuredOutputSchema: obj({ pages: arr(obj({ page: PageId, name: str() })) }),
		execute: async (_args, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const listed = await ctx.get(ThingsList, {
						workspace: here.info.value.workspace,
						kind: PageKind.name,
						from: "",
					});
					const watched = await listed.list.watch(ctx);
					try {
						return {
							pages: watched.value.rows
								.filter((row) => row.ticks.includes("read"))
								.map((row) => ({ page: row.thing as unknown as PageId, name: row.name })),
						};
					} finally {
						await watched.stop();
					}
				}, context),
			),
	});
}

/** `artifacts__page__read`: reads a page's source and its version. */
function read() {
	return defineTool({
		name: "read",
		description: `Reads an artifact page's source (${PAGE_FROM}). Answers \`{ source, version }\`.`,
		parameters: obj({ page: PageId }),
		structuredOutputSchema: obj({ source: str(), version: int({ min: 1 }) }),
		execute: async ({ page }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const thing = await getThingWith(PageKind, page, "read", ctx);
					return await thing.readSource({}, ctx);
				}, context),
			),
	});
}

/** `artifacts__page__write`: sets a page's whole source. */
function write() {
	return defineTool({
		name: "write",
		description:
			`Sets an artifact page's whole source (${PAGE_FROM}). Pass \`expectedVersion\` from your last read to be ` +
			"refused instead of overwriting a person's edit. Answers `{ version }`.",
		parameters: obj({ page: PageId, source: PageSource, expectedVersion: opt(int({ min: 1 })) }),
		structuredOutputSchema: obj({ version: int({ min: 1 }) }),
		execute: async ({ page, source, expectedVersion }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const thing = await getThingWith(PageKind, page, "write", ctx);
					return await thing.writeSource(
						{ source, ...(expectedVersion === undefined ? {} : { expectedVersion }) },
						ctx,
					);
				}, context),
			),
	});
}

/** `artifacts__page__revisions`: lists a page's kept revisions. */
function revisions() {
	return defineTool({
		name: "revisions",
		description: `Lists an artifact page's revisions, the newest first (${PAGE_FROM}). Answers \`{ revisions }\`.`,
		parameters: obj({ page: PageId }),
		structuredOutputSchema: obj({ revisions: RevisionRows }),
		execute: async ({ page }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const thing = await getThingWith(PageKind, page, "read", ctx);
					return { revisions: await thing.revisions({}, ctx) };
				}, context),
			),
	});
}

/** `artifacts__page__restore`: makes an old revision current again. */
function restore() {
	return defineTool({
		name: "restore",
		description: `Makes one of a page's earlier revisions current again, written as a new one (${PAGE_FROM}). Answers \`{ version }\`.`,
		parameters: obj({ page: PageId, version: int({ min: 1 }) }),
		structuredOutputSchema: obj({ version: int({ min: 1 }) }),
		execute: async ({ page, version }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const thing = await getThingWith(PageKind, page, "write", ctx);
					return await thing.restore({ version }, ctx);
				}, context),
			),
	});
}

/** `artifacts__page__publish`: shares a page through a stable link. */
function publish() {
	return defineTool({
		name: "publish",
		description:
			`Shares an artifact page through a stable link on the Pi, pinned to \`latest\` or one revision (${PAGE_FROM}). ` +
			"Use it only when the person asks for a link. Answers `{ slug }`.",
		parameters: obj({ page: PageId, pin: opt(SharePin) }),
		structuredOutputSchema: obj({ slug: str() }),
		execute: async ({ page, pin }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const thing = await getThingWith(PageKind, page, "write", ctx);
					return await thing.publish({ ...(pin === undefined ? {} : { pin }) }, ctx);
				}, context),
			),
	});
}

/** `artifacts__page__unpublish`: stops sharing a page. */
function unpublish() {
	return defineTool({
		name: "unpublish",
		description: `Stops sharing an artifact page, keeping its slug for later (${PAGE_FROM}). Answers \`{ ok: true }\`.`,
		parameters: obj({ page: PageId }),
		structuredOutputSchema: obj({ ok: bool() }),
		execute: async ({ page }, _api, context) => {
			await chord(async (ctx) => {
				const thing = await getThingWith(PageKind, page, "write", ctx);
				await thing.unpublish({}, ctx);
			}, context);
			return answered({ ok: true });
		},
	});
}
