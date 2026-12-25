// The names only the memory plugin's own facets share: the memory tools' installed names, behind code mode.

import { agentTool } from "@earendil-works/pi-roam/v1";
import { MemoryToolsKind } from "./contract.ts";

/** The tool saving a new memory entry: `memory__tools__add`. */
export const ADD_TOOL = agentTool(MemoryToolsKind.name, "add");

/** The tool editing a memory entry: `memory__tools__patch`. */
export const PATCH_TOOL = agentTool(MemoryToolsKind.name, "patch");

/** The tool removing a memory entry: `memory__tools__remove`. */
export const REMOVE_TOOL = agentTool(MemoryToolsKind.name, "remove");

/** The tool searching the active memory entries: `memory__tools__search`. */
export const SEARCH_TOOL = agentTool(MemoryToolsKind.name, "search");

/** The tool listing the stores' entries and drafts: `memory__tools__list`. */
export const LIST_TOOL = agentTool(MemoryToolsKind.name, "list");

/** The tools that change memory: refused while the approval mode is `off`. */
export const WRITE_TOOLS: ReadonlySet<string> = new Set([ADD_TOOL, PATCH_TOOL, REMOVE_TOOL]);
