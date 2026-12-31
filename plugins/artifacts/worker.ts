// The Artifacts plugin on a session's worker: the page kind's tools behind code mode (`make`, `list`, `read`, `edit`,
// `write`, `revisions`, `restore`, `publish`, `unpublish`, through `thingTools`) and what tells an agent when a page is
// worth making. A save from a tool lands beside what people type (Markdown) or is refused when it is stale (HTML).

import {
	agentTool,
	arr,
	type Ctx,
	defineFacet,
	int,
	Locate,
	mayMake,
	NOT_ASKED,
	obj,
	opt,
	type PiRoamPrincipal,
	PublicBase,
	str,
	ThingsList,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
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
import { type ThingMentionWorker, thingMention } from "@earendil-works/pi-roam/v1/worker/mentions";
import { PageEdits, PageFormat, PageId, PageKind, PageRead, PageSource, RevisionRows, sharedPath } from "./contract.ts";
import { looksLikeHtml, outsideAddresses } from "./frame.ts";

/** Where a page's id comes from, as the tools' descriptions say it. */
const PAGE_FROM = "`page` from `pi__things__workspace__things` (a row's `thing`) or a make's answer";

/** The tool that shows a page to the person: making one shows nothing by itself. */
const OPEN = agentTool(Workspace.name, "open");

/** Pi Roam's own kinds, which most deliverables belong in: their make tools as an agent calls them. */
const MAKE_DOCUMENT = agentTool(DocumentKind.name, "make");
const MAKE_WIDGET = agentTool(WidgetKind.name, "make");
const MAKE_CANVAS = agentTool(BoardKind.name, "make");

/**
 * When an artifact page is worth making, and when Pi Roam's own kinds are the better home: the one line every agent
 * gets, and the guide's start.
 */
const WHEN =
	"Artifact pages: use one when the person says artifact, wants a link to open it alone or a Markdown text whose " +
	"earlier versions can be restored, or when you update a page that exists. Otherwise a deliverable that stands on its " +
	`own (roughly 15 lines or more) goes in Pi Roam's own kinds, not the transcript: \`${MAKE_DOCUMENT}\` for a report, ` +
	`plan or notes, \`${MAKE_WIDGET}\` for a dashboard or an interactive tool, \`${MAKE_CANVAS}\` for a sketch. The ` +
	"Artifacts library lists all of them.";

/** How to use the tools and keep a page lean. Plain English, never messages. */
export const PAGE_GUIDE = [
	WHEN,
	"Never move or remake a page that exists as another kind unless the person asks: its link and versions stay with it. " +
		"Markdown is the default format; HTML is for a page that must be drawn or interactive.",
	`Make one with \`artifacts__page__make\`, then show it beside the chat with \`${OPEN}({ thing: page })\`: the ` +
		"person sees nothing until you do.",
	"A page is saved in your session's project when you may make one there, so the project's other sessions see it, else " +
		"in your session, which the answer's `note` says: tell the person, who can press Move to project on the page. Pass your " +
		"session as `workspace` for a page only this session needs.",
	"A Markdown page is one live text: headings, lists, tables, links, code blocks, TeX formulas and ```mermaid diagrams " +
		"are drawn, and of raw HTML only plain formatting such as `<b>`, `<kbd>` or `<details>`. Change it with `edit` (exact replacements), which merges with what the person " +
		"types meanwhile. `write` replaces the whole source: pass `expectedVersion` from your last `read`, so only what you " +
		"changed is applied. You are not told when the person edits a page: `read` it before you build on what it says.",
	"An HTML page is one self-contained document in a sandboxed frame with no network: inline every style and script, " +
		"draw charts with SVG or canvas, embed images as `data:`. A CDN script, web font, remote image or fetch is blocked. " +
		"When an answer lists `blocked` addresses, inline or remove them. A form runs your own submit handler and " +
		"sends nothing, a link opens once the person agrees, a download the page starts is blocked, and `localStorage` " +
		"throws. A stale `expectedVersion` is refused: read again.",
	"`publish` answers a `link` to the page alone, full screen. It opens only for an owner of this Pi, signed in, so it is " +
		"for the person's own other devices, not for sending to someone else. Publish only when the person asks for a link.",
	"Keep a page lean: CSS and SVG before images, no embedded photos, data summarized rather than inlined, because a " +
		"styled page costs output tokens like any other answer. Update the page you made rather than making another.",
].join("\n");

/** An HTML source's outside addresses, for the answer of a make or a save; nothing where there are none. */
function blockedIn(source: string, format: PageFormat): { blocked?: string[] } {
	const blocked = format === "html" ? outsideAddresses(source) : [];
	return blocked.length === 0 ? {} : { blocked };
}

/** The page a make answered, for its card in the chat. */
function pageOf(answer: unknown): { page?: string } {
	const page = (answer as { page?: unknown } | undefined)?.page;
	return typeof page === "string" ? { page } : {};
}

/** What a save answers: its version, and the outside addresses its frame will block. */
const Saved = obj({ version: int({ min: 1 }), blocked: opt(arr(str())) });

/**
 * What a page named in a message tells the agents: its source as it is then. What is past the message's budget is cut, and
 * said, by Pi Roam.
 */
export const expandPage: NonNullable<ThingMentionWorker<typeof PageKind>["expand"]> = async (page, _budget, ctx) => {
	const read = withTicks(page, "read");
	if (read === undefined) return { kind: "unavailable" };
	const { format, version, source } = await read.readSource({}, ctx);
	return { kind: "expanded", content: [{ type: "text", text: `${format}, version ${version}:\n${source}` }] };
};

export default defineFacet((_host, self) => {
	thingTools(self, PageKind, {
		description: WHEN,
		instructions: PAGE_GUIDE,
		tools: ({ here }) => [
			make(here),
			list(here),
			read(),
			edit(),
			write(),
			revisions(),
			restore(),
			publish(),
			unpublish(),
		],
	});
	thingHarness(self, PageKind, () => ({
		description: "Artifacts: pages the agents and people write together, opened beside the chat.",
		instructions: PAGE_GUIDE,
		tools: [],
	}));
	thingMention(self, PageKind, { expand: expandPage });
});

/** What a make answers when its page stayed in the session although a project is above it. */
const IN_SESSION =
	"Saved in your session, where the project's other sessions don't see it: you may not make pages in the project. " +
	"Tell the person: Move to project, on the page, puts it there.";

/**
 * Where a make that names no place goes: the project the session is in (`project`), when the agents may make a page
 * there and its things show in the session; else the session (`undefined`), with a `note` when they may not.
 */
async function defaultPlace(
	here: SessionObjects["here"],
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ readonly project?: WorkspaceId; readonly note?: string }> {
	const { info } = here;
	const { located } = await ctx.get(Locate, { ...NOT_ASKED, workspace: info.value.workspace });
	const above = located.value.kind === "ready" ? located.value.path : [];
	const project = above.findLast((row) => row.kind === Project.name);
	// A session that shows nothing from above wouldn't show the page either.
	if (project === undefined || !info.value.present || !info.value.showsThings) return {};
	// Most sessions' agents have no role above their session: the project is then on their path, and closed to them.
	if (!project.present) return { note: IN_SESSION };
	const { makes } = await ctx.get(Workspace, { workspace: project.workspace });
	return makes !== undefined && mayMake(makes.value, PageKind) ? { project: project.workspace } : { note: IN_SESSION };
}

/** `artifacts__page__make`: makes a page, starting from `source`. */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			"Makes an artifact page from `source` (left out: empty), in your session's project when you may make one there, " +
			`else in your session, or in a place (${WORKSPACE_FROM}). \`format\`: \`markdown\` or \`html\` (left out: HTML for a whole HTML document, else ` +
			"Markdown). Answers `{ page }`, with `blocked` when the HTML asks for outside addresses, which don't load, and " +
			"`note` when it stayed in your session. " +
			`Next, show it: ${OPEN}({ thing: page }). ${MAKER_NOTE}`,
		parameters: obj({
			workspace: opt(WorkspaceId),
			name: str({ min: 1, max: 200 }),
			format: opt(PageFormat),
			source: opt(PageSource),
		}),
		structuredOutputSchema: obj({ page: PageId, blocked: opt(arr(str())), note: opt(str()) }),
		subject: ({ name }, outcome) => ({ ...pageOf(outcome?.structuredOutput), name }),
		execute: async ({ workspace, name, source = "", format: asked }, _api, context) => {
			const format = asked ?? (looksLikeHtml(source) ? "html" : "markdown");
			const input = { source, format };
			return answered(
				await chord(async (ctx) => {
					const { project, note } = workspace === undefined ? await defaultPlace(here, ctx) : {};
					const page = await makeAsAgents(here, workspace ?? project, PageKind, { name, input }, ctx);
					return { page, ...blockedIn(source, format), ...(note === undefined ? {} : { note }) };
				}, context),
			);
		},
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

/** `artifacts__page__read`: reads a page's source, its version and its format. */
function read() {
	return defineTool({
		name: "read",
		description:
			`Reads an artifact page's source as it is now, or its revision \`version\` (${PAGE_FROM}). ` +
			"Answers `{ source, version, format }`.",
		parameters: obj({ page: PageId, version: opt(int({ min: 1 })) }),
		structuredOutputSchema: PageRead,
		execute: async ({ page, version }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const thing = await getThingWith(PageKind, page, "read", ctx);
					return await thing.readSource(version === undefined ? {} : { version }, ctx);
				}, context),
			),
	});
}

/** `artifacts__page__edit`: exact replacements in a page's source now. */
function edit() {
	return defineTool({
		name: "edit",
		description:
			`Applies \`edits\` to an artifact page's source as it is now (${PAGE_FROM}), in order: each \`old\` must occur ` +
			"exactly once, or nothing changes. What a person types meanwhile stays. Answers `{ version }`, with `blocked` " +
			"when an HTML page asks for outside addresses.",
		parameters: obj({ page: PageId, edits: PageEdits }),
		structuredOutputSchema: Saved,
		subject: ({ page }) => ({ page }),
		execute: async ({ page, edits }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const thing = await getThingWith(PageKind, page, "write", ctx);
					const { version } = await thing.edit({ edits }, ctx);
					const saved = await thing.readSource({ version }, ctx);
					return { version, ...blockedIn(saved.source, saved.format) };
				}, context),
			),
	});
}

/** `artifacts__page__write`: sets a page's whole source. */
function write() {
	return defineTool({
		name: "write",
		description:
			`Sets an artifact page's whole source (${PAGE_FROM}); \`edit\` is safer for a few changes. Pass ` +
			"`expectedVersion` from your last read: a Markdown page then keeps what a person typed since, an HTML page " +
			"refuses a stale save. Answers `{ version }`, with `blocked` when an HTML page asks for outside addresses.",
		parameters: obj({ page: PageId, source: PageSource, expectedVersion: opt(int({ min: 1 })) }),
		structuredOutputSchema: Saved,
		subject: ({ page }) => ({ page }),
		execute: async ({ page, source, expectedVersion }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const thing = await getThingWith(PageKind, page, "write", ctx);
					const base = expectedVersion === undefined ? {} : { expectedVersion };
					const { version } = await thing.writeSource({ source, ...base }, ctx);
					const { format } = await thing.readSource({ version }, ctx);
					return { version, ...blockedIn(source, format) };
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
		subject: ({ page }) => ({ page }),
		execute: async ({ page, version }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const thing = await getThingWith(PageKind, page, "write", ctx);
					return await thing.restore({ version }, ctx);
				}, context),
			),
	});
}

/** `artifacts__page__publish`: shares a page by its link. */
function publish() {
	return defineTool({
		name: "publish",
		description:
			`Shares an artifact page by a link that opens the page alone, for the Pi's owners only (${PAGE_FROM}). The link ` +
			"stays the same and shows the newest version, or revision `version` only. Answers `{ link }`: a path alone is " +
			"on this Pi's own address.",
		parameters: obj({ page: PageId, version: opt(int({ min: 1 })) }),
		structuredOutputSchema: obj({ link: str() }),
		execute: async ({ page, version }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const thing = await getThingWith(PageKind, page, "write", ctx);
					const { slug } = await thing.publish({ pin: version === undefined ? "latest" : String(version) }, ctx);
					const { base } = await ctx.get(PublicBase, {});
					return { link: `${base.value ?? ""}${sharedPath(slug)}` };
				}, context),
			),
	});
}

/** `artifacts__page__unpublish`: a shared page's link stops opening. */
function unpublish() {
	return defineTool({
		name: "unpublish",
		description: `Stops sharing an artifact page: its link opens nothing until it is published again (${PAGE_FROM}).`,
		parameters: obj({ page: PageId }),
		structuredOutputSchema: obj({}),
		execute: async ({ page }, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const thing = await getThingWith(PageKind, page, "write", ctx);
					await thing.unpublish({}, ctx);
					return {};
				}, context),
			),
	});
}
