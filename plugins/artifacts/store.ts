// The Artifacts store on the server (`ArtifactsStore`): each page's revisions, keyed by its thing id, the newest kept
// last. A revision is written once and never changed; the server says which go (`drop`). All of it lives as
// long as the thing (the kind's `deleted` clears it). It checks no caller: the things layer admits them.

import { randomBytes } from "node:crypto";
import {
	and,
	arr,
	bool,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	int,
	invalid,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import {
	PageFormat,
	PageId,
	PageSource,
	PageStats,
	RevisionRow,
	SharePin,
	SharePublished,
	ShareRow,
	ShareState,
	SOURCE_BYTES_MAX,
} from "./contract.ts";
import { artifactsPlugin } from "./plugin.ts";

/** Every page's revisions, keyed by the page's thing id; its named queries and every write. */
export const ArtifactsStore = artifactsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Revision `version` of page `page` (the newest when left out). Refused when it has none. */
		read: method(
			obj({ page: PageId, version: opt(int({ min: 1 })) }),
			obj({ source: str(), version: int({ min: 1 }) }),
		),
		/** What page `page` is; a page made before formats were kept is HTML. */
		format: method(obj({ page: PageId }), PageFormat),
		/** Says what page `page` is, once, as it is made. */
		setFormat: method(obj({ page: PageId, format: PageFormat })),
		/** Page `page`'s format row, for whoever follows it. */
		formats: queries(obj({ format: PageFormat }), { ofPage: obj({ page: PageId }) }),
		/** Page `page`'s revision count, its newest save and its share state. */
		stats: method(obj({ page: PageId }), PageStats),
		/** Writes page `page`'s next revision; refused when `expectedVersion` is not the newest. */
		write: method(
			obj({
				page: PageId,
				source: PageSource,
				author: str(),
				expectedVersion: opt(int({ min: 1 })),
			}),
			obj({ version: int({ min: 1 }) }),
		),
		/** Page `page`'s revisions, the newest first. */
		revisions: queries(RevisionRow, { ofPage: obj({ page: PageId }) }),
		/** Drops revisions `versions` of page `page`. Safe to repeat. */
		drop: method(obj({ page: PageId, versions: arr(int({ min: 1 })) })),
		/** Makes revision `version` of page `page` current, written as a new revision. */
		restore: method(
			obj({ page: PageId, version: int({ min: 1 }), author: str() }),
			obj({ version: int({ min: 1 }) }),
		),
		/** Removes a page's revisions. Safe to repeat. */
		clear: method(obj({ page: PageId })),
		/** Shares page `page`, pinned to `latest` or one revision; answers its slug, the same one it had. */
		publish: method(obj({ page: PageId, pin: opt(SharePin) }), SharePublished),
		/** Stops sharing page `page`, keeping its slug. */
		unpublish: method(obj({ page: PageId })),
		/** Page `page`'s share state. */
		shareState: method(obj({ page: PageId }), ShareState),
		/** Page `page`'s share row, for whoever follows it. */
		shares: queries(ShareState, { ofPage: obj({ page: PageId }) }),
		/** The page a slug names while it is shared: what the shared route resolves. */
		bySlug: queries(ShareRow, { one: obj({ slug: str() }) }),
	},
});

/** One row per shared page: whether it is shared, its slug and how it is pinned. */
const Share = artifactsPlugin.table("share", {
	version: 1,
	columns: { page: PageId, on: bool(), slug: str(), pin: str() },
	key: ["page"],
});

/** One row per page: what its source is. A page without one is HTML (made before formats were kept). */
const Formats = artifactsPlugin.table("formats", {
	version: 1,
	columns: { page: PageId, markdown: bool() },
	key: ["page"],
});

/** One row per revision, never changed once written. The key orders a page's revisions. */
const Revisions = artifactsPlugin.table("revisions", {
	version: 1,
	columns: { page: PageId, version: int(), source: str(), writtenAt: EpochMs, author: str() },
	key: ["page", "version"],
});

/** Serves `ArtifactsStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve<typeof ArtifactsStore>(ArtifactsStore, (_params, self) => {
		const revisions = self.table(Revisions);
		const share = self.table(Share);
		const formats = self.table(Formats);
		/** Page `page`'s newest revision as stored, read in `tx` (the key's last row). */
		const newestIn = async (tx: Tx, page: PageId) => (await tx.page(revisions, newestFirst(page), 1)).items[0];
		return {
			read: ({ page, version }, ctx) =>
				self.tx(async (tx) => {
					const row =
						version === undefined ? await newestIn(tx, page) : await tx.get(revisions, { page, version });
					if (row === undefined) throw version === undefined ? noVersion(page) : noRevision(page, String(version));
					return { source: row.source, version: row.version };
				}, ctx),
			format: ({ page }, ctx) => self.tx(async (tx) => formatOf(await tx.get(formats, { page })), ctx),
			setFormat: ({ page, format }, ctx) =>
				self.tx(async (tx) => {
					tx.put(formats, { page, markdown: format === "markdown" });
					return null;
				}, ctx),
			formats: self.queries(
				formats,
				{ map: (row) => ({ format: formatOf(row) }), reads: ["markdown"] },
				{ ofPage: ({ page }: { page: PageId }) => query(Formats).where((row) => eq(row.page, page)) },
			),
			stats: async ({ page }, ctx) => {
				const newest = await self.tx(async (tx) => (await tx.page(revisions, newestFirst(page), 1)).items[0], ctx);
				// A transaction holds one table: the share state is read in its own.
				const shareState = await self.tx(async (tx) => shareStateOf(await tx.get(share, { page })), ctx);
				return {
					versions: newest?.version ?? 0,
					savedAt: newest?.writtenAt,
					savedBy: newest?.author,
					share: shareState,
				};
			},
			write: ({ page, source, author, expectedVersion }, ctx) =>
				self.tx(async (tx) => {
					const newest = await newestIn(tx, page);
					const current = newest?.version ?? 0;
					if (expectedVersion !== undefined && expectedVersion !== current)
						throw stale(page, expectedVersion, current);
					checkSize(source);
					const version = current + 1;
					tx.put(revisions, { page, version, source, writtenAt: epochNow(), author });
					return { version };
				}, ctx),
			revisions: self.queries(
				revisions,
				{
					map: ({ version, writtenAt, author }) => ({ version, writtenAt, author }),
					reads: ["version", "writtenAt", "author"],
				},
				{ ofPage: ({ page }: { page: PageId }) => newestFirst(page) },
			),
			drop: ({ page, versions }, ctx) =>
				self.tx(async (tx) => {
					for (const version of versions) tx.delete(revisions, { page, version });
					return null;
				}, ctx),
			publish: async ({ page, pin }, ctx) => {
				const pinned = pin ?? "latest";
				if (pinned !== "latest") {
					const wanted = Number(pinned);
					if (!Number.isInteger(wanted) || wanted < 1) throw noRevision(page, pinned);
					// A transaction holds one table: the pin is checked in a read-only one over the revisions, then the
					// share write opens its own.
					const exists = await self.tx(
						async (tx) => (await tx.get(revisions, { page, version: wanted })) !== undefined,
						ctx,
					);
					if (!exists) throw noRevision(page, pinned);
				}
				return self.tx(async (tx) => {
					const kept = await tx.get(share, { page });
					const slug = kept?.slug ?? freshSlug();
					tx.put(share, { page, on: true, slug, pin: pinned });
					return { slug };
				}, ctx);
			},
			unpublish: ({ page }, ctx) =>
				self.tx(async (tx) => {
					const kept = await tx.get(share, { page });
					if (kept !== undefined) tx.put(share, { ...kept, on: false });
					return null;
				}, ctx),
			shareState: ({ page }, ctx) => self.tx(async (tx) => shareStateOf(await tx.get(share, { page })), ctx),
			shares: self.queries(
				share,
				{ map: shareStateOf, reads: ["on", "slug", "pin"] },
				{ ofPage: ({ page }: { page: PageId }) => query(Share).where((row) => eq(row.page, page)) },
			),
			bySlug: self.queries(
				share,
				{ map: ({ page, slug, pin }) => ({ page, slug, pin }), reads: ["page", "slug", "pin"] },
				{
					one: ({ slug }: { slug: string }) =>
						query(Share).where((row) => and(eq(row.slug, slug), eq(row.on, true))),
				},
			),
			// Written as the caller's own save: who restored it, not who wrote it first.
			restore: ({ page, version, author }, ctx) =>
				self.tx(async (tx) => {
					const old = await tx.get(revisions, { page, version });
					if (old === undefined) throw noRevision(page, String(version));
					const newest = await newestIn(tx, page);
					const next = (newest?.version ?? 0) + 1;
					tx.put(revisions, {
						page,
						version: next,
						source: old.source,
						writtenAt: epochNow(),
						author,
					});
					return { version: next };
				}, ctx),
			// A transaction holds one table: each delete is one of its own.
			clear: async ({ page }, ctx) => {
				await self.tx(async (tx) => {
					tx.deleteWhere(revisions, (row) => eq(row.page, page));
					return null;
				}, ctx);
				await self.tx(async (tx) => {
					tx.delete(share, { page });
					return null;
				}, ctx);
				await self.tx(async (tx) => {
					tx.delete(formats, { page });
					return null;
				}, ctx);
				return null;
			},
		};
	});
}

/** What a page's format row says; none is HTML. */
function formatOf(row: { readonly markdown: boolean } | undefined): PageFormat {
	return row?.markdown === true ? "markdown" : "html";
}

/** A page's share state as its store row says it: off, or on with its slug and pin. */
function shareStateOf(kept: { readonly on: boolean; readonly slug: string; readonly pin: string } | undefined) {
	if (kept === undefined) return { on: false };
	// A field left out, never `undefined`: with `pin: undefined` an open page never learned that sharing had stopped.
	return kept.on ? { on: true, slug: kept.slug, pin: kept.pin } : { on: false, slug: kept.slug };
}

/** Page `page`'s revisions, the newest first: the key, the page fixed. */
function newestFirst(page: PageId) {
	return query(Revisions)
		.where((row) => eq(row.page, page))
		.orderBy((row) => row.version, "desc");
}

/** Refuses `source` past `SOURCE_BYTES_MAX` of UTF-8, saying its size. */
function checkSize(source: string): void {
	const bytes = Buffer.byteLength(source, "utf8");
	if (bytes <= SOURCE_BYTES_MAX) return;
	const mib = (bytes / (1024 * 1024)).toFixed(1);
	throw invalid("args", `artifacts: the page is ${mib} MiB (${bytes} bytes of UTF-8); at most 4 MiB`, {});
}

/** The refusal of a save against a version the page has moved past: it names the current one. */
function stale(page: string, wanted: number, current: number) {
	return invalid("args", `artifacts: ${page} is at version ${current}, not ${wanted}; read it again`, {});
}

/** The refusal of a page that has no revision yet. */
function noVersion(page: string) {
	return invalid("args", `artifacts: ${page} has no version`, {});
}

/**
 * A slug: twelve characters of lowercase base32 from 60 random bits. Chosen without a lookup because a transaction
 * holds one table and a collision needs about 3e9 shared pages before it is likely.
 */
function freshSlug(): string {
	const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
	let slug = "";
	for (const byte of randomBytes(12)) slug += alphabet[byte % 32];
	return slug;
}

/** The refusal of a revision the page does not have. */
function noRevision(page: string, pin: string) {
	return invalid("args", `artifacts: ${page} has no revision ${pin}`, {});
}
