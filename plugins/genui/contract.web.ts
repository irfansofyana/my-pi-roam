// The GenUI plugin's names on the page (`/v1/web`'s `plugin`): the slot that keeps a form being filled in.

import { nullable } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import { FormAnswer } from "./contract.ts";

/**
 * A form's answer so far, by its request, until it is sent or skipped: opening another session meanwhile, or loading
 * the page again, keeps it.
 */
export const FormDrafts = plugin("genui").pageSlot<FormAnswer | null>("drafts", {
	initial: null,
	stored: { version: 1, schema: nullable(FormAnswer), evict: "last" },
});
