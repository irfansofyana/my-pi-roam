// The Artifacts plugin on the server: the page kind over its revisions (`ArtifactsStore`) and, for a Markdown page, its
// live text (`PageText`, kept by the base), and the route that serves an HTML page into its frame. The things layer
// makes, links, admits and deletes pages. A make's first revision is written before the commit that makes the page
// (`making`); its revisions go when the thing goes (`deleted`), its text with the thing.
//
// A Markdown page's text is kept as it is typed, and becomes a revision when a person is done, when it is read whole,
// on both sides of a save, so what a person typed is in the history before an agent's change lands on it, and when the
// person is gone without a word (a tab closed or loaded again). A page's saves run one at a time (`inTurn`).

import {
	type Caller,
	type Ctx,
	callerKeyOf,
	checkValue,
	contribute,
	defineFacet,
	type FacetHost,
	forbidden,
	invalid,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import {
	abortWhenLost,
	admitOwner,
	Http,
	type HttpRequest,
	type HttpResponse,
	ServerRuntime,
	serveSelections,
	setRowFacts,
	Things,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	AllPages,
	MARKDOWN_BYTES_MAX,
	PageId,
	PageKind,
	PageText,
	PageView,
	REVISIONS_MAX,
	SharedLink,
} from "./contract.ts";
import { FRAME_PATH, framed, frameHeaders, framePath, looksLikeHtml } from "./frame.ts";
import { messages } from "./messages.ts";
import { artifactsPlugin } from "./plugin.ts";
import { ArtifactsStore, serveStore } from "./store.ts";
import { ticked } from "./task-line.ts";
import { thinned } from "./thinning.ts";

/** Every Markdown page's live text, bounded for a person's typing and for a server edit alike. */
const Text = artifactsPlugin.textServer(PageKind, PageText, { maxLength: MARKDOWN_BYTES_MAX, check: checkMarkdown });

export default defineFacet((host) => {
	serveStore(host);
	serveSelections(host, [AllPages]);
	serveFrames(host);
	serveSharedLinks(host);
	const inTurn = turns();
	/** Who typed last in each page whose text has moved since its newest revision. */
	const typists = new Map<PageId, string>();
	/** Keeps `page`'s text as a revision, by `by` or whoever typed last, unless it is the newest already. In its turn. */
	const keepText = async (
		store: Reference<typeof ArtifactsStore>,
		text: { read(ctx: Ctx<PiRoamPrincipal>): Promise<{ readonly text: string }> },
		page: PageId,
		by: string | undefined,
		ctx: Ctx<PiRoamPrincipal>,
	) => {
		const author = by ?? typists.get(page) ?? UNKNOWN;
		// Whoever types while this runs is noted anew.
		typists.delete(page);
		const { text: source } = await text.read(ctx);
		const last = await store.read({ page }, ctx);
		if (last.source === source) return { version: last.version, source, wrote: false };
		const { version } = await store.write({ page, source, author }, ctx);
		return { version, source, wrote: true };
	};
	thingServer(host, PageKind, {
		texts: [Text],
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(ArtifactsStore, {});
			const things = self.get(Things, {});
			const text = Text.at(self, thing, caller);
			const author = authorOf(caller);
			const runtime = self.registry(ServerRuntime);
			const newest = self.liveQuery(store.revisions.ofPage, { page: thing }, { first: 1 });
			const formats = self.liveQuery(store.formats.ofPage, { page: thing }, { first: 1 });
			const shares = self.liveQuery(store.shares.ofPage, { page: thing }, { first: 1 });
			/** After a save: drops the revisions past the bound and tells the lists. A failure never undoes the save. */
			const told = async <T>(done: T, ctx: Ctx<PiRoamPrincipal>): Promise<T> => {
				await afterSave(store, things, thing, ctx);
				return done;
			};
			/** Keeps the text now as a revision, by `by` or whoever typed last, if it isn't the newest already. */
			const kept = (by: string | undefined, ctx: Ctx<PiRoamPrincipal>) => keepText(store, text, thing, by, ctx);
			/** Changes a Markdown page's text by `change`, with a revision of the text on both sides of it. */
			const changed = (change: () => Promise<unknown>, ctx: Ctx<PiRoamPrincipal>) =>
				inTurn(thing, async () => {
					await kept(undefined, ctx);
					await change();
					const { version } = await kept(author, ctx);
					return told({ version }, ctx);
				});
			/** Notes that this caller typed: the revision to come is theirs. */
			const typed = () => typists.set(thing, author);
			// The caller is gone, by whichever way: what they typed and nobody kept becomes a version.
			self.open(
				async () => null,
				async (_opened, _reason, ctx) => {
					if (typists.get(thing) !== author) return;
					try {
						await runtime.value.host.root(async (root) => {
							const [kept, lists] = [await root.get(ArtifactsStore, {}), await root.get(Things, {})];
							await inTurn(thing, async () => {
								await Text.writing(thing, "", caller, root, (now) =>
									keepText(kept, now, thing, undefined, root),
								);
								await afterSave(kept, lists, thing, root);
							});
						}, ctx);
					} catch (error) {
						// The text itself is safe: the next read or save makes the version.
						if (!isChordError(error, "released")) reportError(`artifacts: ${thing} was not kept`, error, ctx);
					}
				},
			);
			return {
				...text.members,
				textEdit: async (batch, ctx) => {
					const taken = await text.members.textEdit(batch, ctx);
					typed();
					return taken;
				},
				now: () =>
					self.derive([newest, formats, shares], ([{ rows }, { rows: format }, { rows: share }]) => ({
						version: rows[0]?.version ?? 1,
						format: format[0]?.format ?? "html",
						share: share[0] ?? { on: false },
					})),
				readSource: async ({ version }, ctx) => {
					const format = await store.format({ page: thing }, ctx);
					if (version !== undefined || format === "html")
						return { ...(await store.read({ page: thing, version }, ctx)), format };
					return inTurn(thing, async () => {
						const { source, version, wrote } = await kept(undefined, ctx);
						const answer = { source, version, format };
						return wrote ? told(answer, ctx) : answer;
					});
				},
				frame: async ({ version }, ctx) => {
					if ((await store.format({ page: thing }, ctx)) !== "html")
						throw invalid("args", `artifacts: ${thing} is a Markdown page, which has no frame`, {});
					const shown = (await store.read({ page: thing, version }, ctx)).version;
					const path = framePath(workspace, thing, shown);
					return { version: shown, url: await signedUrl(path, ctx) };
				},
				stats: (_args, ctx) => store.stats({ page: thing }, ctx),
				writeSource: async ({ source, expectedVersion }, ctx) => {
					if ((await store.format({ page: thing }, ctx)) === "html")
						return inTurn(thing, async () =>
							told(await store.write({ page: thing, source, author, expectedVersion }, ctx), ctx),
						);
					const base =
						expectedVersion === undefined
							? undefined
							: (await store.read({ page: thing, version: expectedVersion }, ctx)).source;
					return changed(() => text.setText(source, ctx, base === undefined ? {} : { base }), ctx);
				},
				edit: async ({ edits }, ctx) => {
					if ((await store.format({ page: thing }, ctx)) === "markdown")
						return changed(() => text.replace(edits, ctx), ctx);
					return inTurn(thing, async () => {
						const { source } = await store.read({ page: thing }, ctx);
						return told(await store.write({ page: thing, source: replaced(source, edits), author }, ctx), ctx);
					});
				},
				tick: async ({ line, text: words, done }, ctx) => {
					const { text: source } = await text.read(ctx);
					const now = ticked(source, { line, text: words }, done);
					if (now === undefined) throw invalid("args", `artifacts: ${thing} has no such task any more`, {});
					await text.setText(now, ctx, { base: source });
					typed();
					return null;
				},
				keep: async (_args, ctx) => {
					if ((await store.format({ page: thing }, ctx)) === "html")
						return { version: (await store.read({ page: thing }, ctx)).version };
					return inTurn(thing, async () => {
						const { version, wrote } = await kept(author, ctx);
						return wrote ? told({ version }, ctx) : { version };
					});
				},
				restore: async ({ version }, ctx) => {
					if ((await store.format({ page: thing }, ctx)) === "html")
						return inTurn(thing, async () =>
							told(await store.restore({ page: thing, version, author }, ctx), ctx),
						);
					const { source } = await store.read({ page: thing, version }, ctx);
					return changed(() => text.setText(source, ctx), ctx);
				},
				revisions: async (_args, ctx) =>
					(await store.revisions.ofPage.page({ page: thing }, REVISIONS_MAX, ctx)).items,
				// In turn: a save's thinning never drops the revision being pinned.
				publish: async ({ pin }, ctx) => {
					const pinned = pin === undefined || pin === null ? {} : { pin };
					return inTurn(thing, async () => told(await store.publish({ page: thing, ...pinned }, ctx), ctx));
				},
				unpublish: async (_args, ctx) =>
					inTurn(thing, async () => told(await store.unpublish({ page: thing }, ctx), ctx)),
				shareState: (_args, ctx) => store.shareState({ page: thing }, ctx),
			};
		},
		/** A new page: its format, text and first revision, before the commit that makes the thing. */
		making: async ({ thing, input }, ctx) => {
			const store = await ctx.get(ArtifactsStore, {});
			const source = input.source ?? "";
			const format = input.format ?? (looksLikeHtml(source) ? "html" : "markdown");
			await store.setFormat({ page: thing, format }, ctx);
			if (format === "markdown") await Text.start(thing, source, ctx);
			await store.write({ page: thing, source, author: authorOf(ctx.principal) }, ctx);
			return { view: PageView };
		},
		/** What the lists show of it, once it is made. */
		made: async ({ thing }, ctx) => {
			await afterSave(await ctx.get(ArtifactsStore, {}), await ctx.get(Things, {}), thing, ctx);
		},
		/** Its revisions go with it. The things layer may run this again; `clear` is safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(ArtifactsStore, {})).clear({ page: thing }, ctx);
		},
	});
});

/** Runs what is given for one page one at a time, in the order asked: a save reads, compares and writes in steps. */
function turns() {
	const last = new Map<PageId, Promise<unknown>>();
	return <T>(page: PageId, run: () => Promise<T>): Promise<T> => {
		const turn = (last.get(page) ?? Promise.resolve()).then(run);
		const over = turn.then(
			() => undefined,
			() => undefined,
		);
		last.set(page, over);
		void over.then(() => {
			if (last.get(page) === over) last.delete(page);
		});
		return turn;
	};
}

/** The author of a revision whose words were typed by whoever had the page open: no one caller's. */
const UNKNOWN = "unknown";

/** After a save of `page`: drops its revisions past the bound and publishes what the lists show. A failure is reported: the save it follows stands. */
async function afterSave(
	store: Reference<typeof ArtifactsStore>,
	things: Reference<typeof Things>,
	page: PageId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	try {
		// Read past the bound: a drop that failed is made up for here.
		const { items } = await store.revisions.ofPage.page({ page }, REVISIONS_MAX * 2, ctx);
		const { versions, savedAt, savedBy, share } = await store.stats({ page }, ctx);
		const gone = thinned(items, REVISIONS_MAX, share.on ? Number(share.pin) : undefined);
		if (gone.length > 0) await store.drop({ page, versions: gone }, ctx);
		if (versions < 1 || savedAt === undefined) return;
		const format = await store.format({ page }, ctx);
		const summary = { version: versions, savedBy: savedBy ?? UNKNOWN, shared: share.on, format };
		await setRowFacts(things, PageKind, { row: page, touchedAt: savedAt, summary }, ctx);
	} catch (error) {
		if (ctx.abortSignal?.aborted !== true) reportError(`artifacts: ${page}'s facts were not published`, error, ctx);
	}
}

/** Who a revision is written by: a person's or a session's key, or `unknown` when the call ran with no principal. */
function authorOf(principal: unknown): string {
	// A worker's principal and an agent's read alike to `callerKeyOf`; only the key is kept here.
	return principal === undefined || principal === null ? UNKNOWN : callerKeyOf(principal as Caller);
}

/** Refuses a Markdown page past `MARKDOWN_BYTES_MAX` of UTF-8, saying its size. */
function checkMarkdown(source: string): void {
	const bytes = Buffer.byteLength(source, "utf8");
	if (bytes <= MARKDOWN_BYTES_MAX) return;
	const mib = (bytes / (1024 * 1024)).toFixed(1);
	throw invalid("args", `artifacts: the page is ${mib} MiB (${bytes} bytes of UTF-8); at most 2 MiB of Markdown`, {});
}

/** `source` with `edits` applied in order, each `old` occurring exactly once; refused whole otherwise. */
function replaced(source: string, edits: readonly { readonly old: string; readonly new: string }[]): string {
	let next = source;
	for (const [index, edit] of edits.entries()) {
		const at = next.indexOf(edit.old);
		if (at === -1) throw invalid("args", `artifacts: edit ${index + 1}'s old text is not in the page`, {});
		if (next.indexOf(edit.old, at + 1) !== -1)
			throw invalid("args", `artifacts: edit ${index + 1}'s old text occurs more than once`, {});
		next = next.slice(0, at) + edit.new + next.slice(at + edit.old.length);
	}
	return next;
}

/** `path` signed in as the calling person's sign-in, for one request: a frame's load carries no other proof. */
async function signedUrl(path: string, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	const { principal } = ctx;
	if (principal?.kind !== "person" || principal.signIn === undefined)
		throw forbidden("artifacts: showing a page needs a person's sign-in", { message: messages.message("noSignIn") });
	return (await (await ctx.get(SignIns, {})).urlToken({ signIn: principal.signIn, path }, ctx)).url;
}

/** Serves the pages links name on `host`, to owners alone; a page no longer shared is gone for whoever has it open. */
function serveSharedLinks(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SharedLink,
		({ slug }, _principal, _admitted, self) => {
			const named = self.liveQuery(self.get(ArtifactsStore, {}).bySlug.one, { slug }, { first: 1 });
			return {
				shared: self.derive([named], ([{ rows }]) =>
					rows[0] === undefined ? null : { page: rows[0].page, pin: rows[0].pin },
				),
			};
		},
		{ admit: admitOwner },
	);
}

/** Serves the page route on `host`, and lets the Pi's page frame it. */
function serveFrames(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, artifactsPlugin.id("frames"), (self) => {
		self.contribute(Http, {
			csp: { "frame-src": ["'self'"] },
			routes: {
				[`GET ${FRAME_PATH}/:workspace/:page/:version`]: { handler: (request, ctx) => served(request, ctx) },
			},
		});
	});
}

/**
 * The answer to `request` on the page route: the revision under the page's own policy, 400 for a malformed address, 403
 * when the person may not read the page (also when that is taken away meanwhile), 404 for a revision it doesn't have.
 */
async function served(request: HttpRequest, ctx: Ctx): Promise<HttpResponse> {
	const { workspace: asked, page: named, version: number } = request.params;
	const version = Number(number);
	// The address is the trust boundary: each part checked against its schema.
	if (checkValue(WorkspaceId, asked) !== undefined || checkValue(PageId, named) !== undefined)
		return { kind: "error", status: 400 };
	if (!Number.isSafeInteger(version) || version < 1) return { kind: "error", status: 400 };
	let page: Reference<typeof PageKind.contract>;
	try {
		page = await ctx.get(PageKind.contract, { workspace: asked as WorkspaceId, thing: named as PageId });
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return { kind: "error", status: 403 };
		throw error;
	}
	const lost = new AbortController();
	try {
		if (page.readSource === undefined) return { kind: "error", status: 403 };
		abortWhenLost(page, "readSource", lost, ctx);
		const { source, format } = await page.readSource({ version }, withAbortSignal(lost.signal, ctx));
		if (lost.signal.aborted) return { kind: "error", status: 403 };
		if (format !== "html") return { kind: "error", status: 404 };
		return { kind: "html", body: framed(source), headers: frameHeaders(request.framer) };
	} catch (error) {
		if (lost.signal.aborted) return { kind: "error", status: 403 };
		if (isChordError(error) && error.code === "invalid") return { kind: "error", status: 404 };
		throw error;
	} finally {
		lost.abort();
		page.release();
	}
}
