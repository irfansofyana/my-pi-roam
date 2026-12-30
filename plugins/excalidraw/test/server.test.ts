// The drawings kind on the server: a drawing is kept with what the hosted server merged, a person's edits go into the
// next drawing from it even after the hosted server forgot it, and a viewer looks without changing anything.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { DrawingsKind } from "../contract.ts";
import { excalidrawPlugin } from "../plugin.ts";
import server from "../server.ts";
import { type StandIn, standIn } from "./hosted-stand-in.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BOX = { type: "rectangle", id: "box", x: 0, y: 0, width: 100, height: 50 };
const MINE = { type: "ellipse", id: "mine", x: 5, y: 5, width: 10, height: 10 };
const NEXT = { type: "text", id: "next", x: 0, y: 80, text: "Next" };

let k: KindServer<typeof DrawingsKind>;
let hosted: StandIn;
beforeEach(async () => {
	hosted = standIn();
	k = await kindServer({ name: excalidrawPlugin.name, root: ROOT, server }, DrawingsKind, context);
});
afterEach(async () => {
	await k.close();
	hosted.restore();
});

/** A person with `role` on a new drawings thing. */
async function someone(role: "editor" | "viewer", thing?: Awaited<ReturnType<typeof k.thingIn>>) {
	const person = await k.person(role);
	const on = thing ?? (await k.thingIn(k.pi, "Drawings", {}));
	await k.role(k.pi, on, { kind: "person", person: person.person }, role);
	return { person, thing: on };
}

const kept = (elements: string | undefined) => JSON.parse(elements ?? "null") as unknown;

describe("the drawings kind", () => {
	it("keeps a drawing, and carries a person's edits into the next one from it", async () => {
		const { person, thing } = await someone("editor");
		await k.holding(person, k.pi, thing, async (ref, ctx) => {
			const first = await ref.draw!({ elements: JSON.stringify([BOX]), call: "call-1" }, ctx);
			const drawn = await ref.drawing!({ call: "call-1" }, ctx);
			assert.equal(drawn?.id, first.id);
			assert.equal(drawn?.edited, false);
			assert.deepEqual(kept(drawn?.elements), [BOX]);

			await ref.save!({ id: first.id, elements: JSON.stringify([BOX, MINE]) }, ctx);
			await ref.note!({ id: first.id, view: "one", text: "Added: line" }, ctx);
			await ref.note!({ id: first.id, view: "one", text: "Added: ellipse mine" }, ctx);
			await ref.note!({ id: first.id, view: "two", text: "Moved: box" }, ctx);
			const edited = await ref.drawing!({ id: first.id }, ctx);
			assert.equal(edited?.edited, true);
			assert.equal(edited?.edits, "Added: ellipse mine\nMoved: box");

			// The hosted server dropped it: ours is given back first.
			hosted.checkpoints.delete(first.id);
			const from = [{ type: "restoreCheckpoint", id: first.id }, { type: "delete", ids: "box" }, NEXT];
			const second = await ref.draw!({ elements: JSON.stringify(from), call: "call-2" }, ctx);
			assert.notEqual(second.id, first.id);
			assert.deepEqual(kept((await ref.drawing!({ id: second.id }, ctx))?.elements), [MINE, NEXT]);
			assert.deepEqual(kept((await ref.drawing!({ id: first.id }, ctx))?.elements), [BOX, MINE], "the first stays");
		});
	});

	it("says why a drawing was refused, and keeps none", async () => {
		const { person, thing } = await someone("editor");
		await k.holding(person, k.pi, thing, async (ref, ctx) => {
			await assert.rejects(ref.draw!({ elements: '[{"type":', call: "a" }, ctx), /JSON text of an array/);
			const unknown = JSON.stringify([{ type: "restoreCheckpoint", id: "gone" }]);
			await assert.rejects(ref.draw!({ elements: unknown, call: "a" }, ctx), /"gone" not found/);
			hosted.broken = () => new Response("Bad gateway", { status: 502 });
			await assert.rejects(ref.draw!({ elements: "[]", call: "a" }, ctx), /answered with status 502/);
			hosted.broken = () => {
				throw new TypeError("fetch failed");
			};
			await assert.rejects(ref.guide!({}, ctx), /can't be reached/);
			assert.equal(await ref.drawing!({ call: "a" }, ctx), null);
			await assert.rejects(ref.save!({ id: "none", elements: "[]" }, ctx), /no drawing none/);
		});
	});

	it("lets a viewer look, not draw or edit", async () => {
		const { person, thing } = await someone("editor");
		await k.holding(person, k.pi, thing, async (ref, ctx) => {
			await ref.draw!({ elements: JSON.stringify([BOX]), call: "call-1" }, ctx);
		});
		const viewer = await someone("viewer", thing);
		await k.holding(viewer.person, k.pi, thing, async (ref, ctx) => {
			assert.deepEqual(kept((await ref.drawing!({ call: "call-1" }, ctx))?.elements), [BOX]);
			assert.equal(ref.save, undefined);
			assert.equal(ref.draw, undefined);
			assert.equal(ref.share, undefined);
		});
	});
});
