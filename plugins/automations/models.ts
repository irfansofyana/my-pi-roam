// Models a new session may use in a place, and the default when an automation names none.

import { type Ctx, invalid, type PiRoamPrincipal, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";

/** The models a new session in `workspace` is offered. */
export async function offeredModels(
	workspace: WorkspaceId,
	root: Ctx<PiRoamPrincipal>,
): Promise<readonly ProviderRows[]> {
	const models = await root.get(SessionModels, { workspace, agents: "new" });
	try {
		await until(models.complete, (complete) => complete, root);
		return await models.list!({}, root);
	} finally {
		models.release();
	}
}

/**
 * The model a new session in `workspace` starts with: the nearest session defaults', else the first offered at medium.
 */
export async function startingModel(workspace: WorkspaceId, root: Ctx<PiRoamPrincipal>): Promise<ModelChoice> {
	const { model } = await nearestDefaults(workspace, root);
	if (model !== null) return model;
	const provider = (await offeredModels(workspace, root)).findLast(({ models }) => models.length > 0);
	const first = provider?.models[0];
	if (provider === undefined || first === undefined)
		throw invalid("args", "automations: no model is offered there: add a model provider first");
	return { provider: provider.provider, model: first.model, thinking: "medium" };
}
