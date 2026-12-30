// The drawings as the server keeps them: a row each, by the thing they are in and their id. The hosted server forgets a
// drawing after 30 days, and its app can't use the browser's storage in our frame, so this copy is the one that lasts.

import {
	and,
	bool,
	type Ctx,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	query,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Drawing, DrawingId, DrawingsId, EDITS_MAX, Elements } from "./contract.ts";
import { excalidrawPlugin } from "./plugin.ts";

/** How many sittings' changes a drawing keeps the words of. */
const SITTINGS_MAX = 20;

/** The drawings, for the server alone. */
export const DrawingsStore = excalidrawPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		byId: method(obj({ thing: DrawingsId, id: DrawingId }), union([Drawing, nul()])),
		byCall: method(obj({ thing: DrawingsId, call: str() }), union([Drawing, nul()])),
		/** Keeps a new drawing. */
		add: method(obj({ thing: DrawingsId, id: DrawingId, call: str(), elements: Elements }), nul()),
		/** Keeps a drawing's elements as a person left them; whether there is such a drawing. */
		save: method(obj({ thing: DrawingsId, id: DrawingId, elements: Elements }), bool()),
		/** Keeps what a person changed in one sitting (`view`), in the place of that sitting's earlier words. */
		note: method(obj({ thing: DrawingsId, id: DrawingId, view: str(), text: str({ max: EDITS_MAX }) }), nul()),
		/** Removes a thing's drawings. Safe to repeat. */
		clear: method(obj({ thing: DrawingsId }), nul()),
	},
});

/** One row per drawing. `sittings`: what people changed, as JSON (`Sitting[]`), the oldest first. */
const Drawings = excalidrawPlugin.table("drawings", {
	version: 1,
	columns: {
		thing: DrawingsId,
		id: str(),
		call: str(),
		elements: str(),
		edited: bool(),
		sittings: str(),
		savedAt: EpochMs,
	},
	key: ["thing", "id"],
});

type Sitting = { readonly view: string; readonly text: string };

/** A row as the drawing it is. */
function drawingOf(row: {
	readonly id: string;
	readonly elements: string;
	readonly edited: boolean;
	readonly sittings: string;
}) {
	const edits = (JSON.parse(row.sittings) as Sitting[]).map((one) => one.text).join("\n");
	return { id: row.id, elements: row.elements, edited: row.edited, edits };
}

/** Serves `DrawingsStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve<typeof DrawingsStore>(DrawingsStore, (_params, self) => {
		const drawings = self.table(Drawings);
		return {
			byId: ({ thing, id }, ctx: Ctx<PiRoamPrincipal>) =>
				self.tx(async (tx) => {
					const row = await tx.get(drawings, { thing, id });
					return row === undefined ? null : drawingOf(row);
				}, ctx),
			byCall: ({ thing, call }, ctx) =>
				self.tx(async (tx) => {
					const wanted = query(Drawings).where((row) => and(eq(row.thing, thing), eq(row.call, call)));
					const row = (await tx.page(drawings, wanted, 1)).items[0];
					return row === undefined ? null : drawingOf(row);
				}, ctx),
			add: ({ thing, id, call, elements }, ctx) =>
				self.tx(async (tx) => {
					tx.put(drawings, { thing, id, call, elements, edited: false, sittings: "[]", savedAt: epochNow() });
					return null;
				}, ctx),
			save: ({ thing, id, elements }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(drawings, { thing, id });
					if (row === undefined) return false;
					tx.put(drawings, { ...row, elements, edited: true, savedAt: epochNow() });
					return true;
				}, ctx),
			note: ({ thing, id, view, text }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(drawings, { thing, id });
					if (row === undefined) return null;
					const others = (JSON.parse(row.sittings) as Sitting[]).filter((one) => one.view !== view);
					const sittings = JSON.stringify([...others, { view, text }].slice(-SITTINGS_MAX));
					tx.put(drawings, { ...row, sittings });
					return null;
				}, ctx),
			clear: ({ thing }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(drawings, (row) => eq(row.thing, thing));
					return null;
				}, ctx),
		};
	});
}
