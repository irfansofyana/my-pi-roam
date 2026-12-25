// The names only the learned skills plugin's own facets share: the tools' installed names, behind code mode.

import { agentTool } from "@earendil-works/pi-roam/v1";
import { SkillToolsKind } from "./contract.ts";

/** The tool creating a learned skill: `learned_skills__tools__create`. */
export const CREATE_TOOL = agentTool(SkillToolsKind.name, "create");

/** The tool updating a learned skill: `learned_skills__tools__patch`. */
export const PATCH_TOOL = agentTool(SkillToolsKind.name, "patch");

/** The tool loading one learned skill: `learned_skills__tools__view`. */
export const VIEW_TOOL = agentTool(SkillToolsKind.name, "view");

/** The tool listing learned skills and drafts: `learned_skills__tools__list`. */
export const LIST_TOOL = agentTool(SkillToolsKind.name, "list");

/** The tool removing a learned skill: `learned_skills__tools__remove`. */
export const REMOVE_TOOL = agentTool(SkillToolsKind.name, "remove");

/** The tools that change skills: refused while the approval mode is `off`. */
export const WRITE_TOOLS: ReadonlySet<string> = new Set([CREATE_TOOL, PATCH_TOOL, REMOVE_TOOL]);
