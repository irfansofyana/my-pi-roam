// What the page does with a session's drawings: finds their thing, and answers a drawing's app through it.

import { idOf, type SessionId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useMessages, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { AppAddress, type Drawing, DrawingsKind, EDITS_MAX } from "./contract.ts";
import { elementsIn, placed } from "./elements.ts";
import { messages } from "./messages.ts";
import type { StageOwner } from "./stage.ts";

/** What the page follows of the thing: nothing; its methods are called. */
const NOTHING = [] as const;

/** The app's address has no parameters. */
const NO_PARAMS = {};

/** A session's drawings on the page. */
export type SessionDrawings = {
	/** Whether the thing is here to ask, may never be (no drawing yet, or not for this person), or isn't known yet. */
	readonly state: "ready" | "none" | "loading";
	/** The drawing of tool call `call`, or drawing `id`; `null` when there is none. */
	find(which: { readonly id?: string; readonly call?: string }): Promise<Drawing | null>;
	/** Whether the app's address can be asked. */
	readonly reachable: boolean;
	/** Answers a stage's app; the page adds what it shows itself. */
	readonly owner: Pick<StageOwner, "address" | "call" | "changed">;
};

/** Session `session`'s drawings. */
export function useDrawings(session: SessionId): SessionDrawings {
	const { t } = useMessages(messages);
	const listed = useThings(session, { kind: DrawingsKind, from: "here" });
	const row = listed.kind === "ready" ? listed.rows.find((each) => each.from === null) : undefined;
	const id = row === undefined ? undefined : idOf(DrawingsKind, row);
	const hold = useThing(DrawingsKind, session, id, NOTHING);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const read = held?.can.read;
	const write = held?.can.write;
	const action = useAction(held);
	const app = useHeld(AppAddress, NO_PARAMS, NOTHING);
	const next = app.kind === "ready" ? app.held.plain : undefined;
	const asking = useAction(next);

	const find: SessionDrawings["find"] = async (which) => {
		if (read === undefined) return null;
		const done = await action.overlap((ctx) => read.drawing(which, ctx));
		if (done.kind === "failed") throw new Error(done.error);
		return done.kind === "done" ? done.value : null;
	};
	const writer = () => {
		if (write === undefined) throw new Error(t("notAllowed"));
		return write;
	};
	const owner: SessionDrawings["owner"] = {
		address: async () => {
			const done = next === undefined ? undefined : await asking.overlap((ctx) => next.next({}, ctx));
			if (done?.kind !== "done") throw new Error(done?.kind === "failed" ? done.error : t("notLoaded"));
			return done.value.url;
		},
		call: async (name, args, stage) => {
			const text = (key: string) => (typeof args[key] === "string" ? (args[key] as string) : "");
			if (name === "read_checkpoint") {
				const drawing = await find({ id: text("id") });
				return drawing === null ? "" : JSON.stringify({ elements: placed(elementsIn(drawing.elements) ?? []) });
			}
			const to = writer();
			if (name === "export_to_excalidraw") {
				const done = await action.overlap((ctx) => to.share({ json: text("json") }, ctx));
				if (done.kind !== "done") throw new Error(done.kind === "failed" ? done.error : t("notAllowed"));
				return done.value.url;
			}
			const { elements: kept } = JSON.parse(text("data")) as { readonly elements?: unknown };
			const elements = JSON.stringify(kept);
			stage.saved(elements);
			const done = await action.overlap((ctx) => to.save({ id: text("id"), elements }, ctx));
			if (done.kind !== "done") throw new Error(done.kind === "failed" ? done.error : t("notAllowed"));
			return "ok";
		},
		changed: (words, stage) => {
			const drawing = stage.drawing;
			if (write === undefined || drawing === undefined || words === "") return;
			void action.overlap((ctx) =>
				write.note({ id: drawing, view: stage.view, text: words.slice(0, EDITS_MAX) }, ctx),
			);
		},
	};
	const loading = listed.kind === "loading" || (id !== undefined && hold.kind === "loading");
	return {
		state: read !== undefined ? "ready" : loading ? "loading" : "none",
		find,
		reachable: next !== undefined,
		owner,
	};
}
