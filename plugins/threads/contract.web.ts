// Page-side extension point of the Threads plugin: other plugins may add a small context line/link to a session row.

import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ComponentType } from "react";
import { threadsWeb } from "./web-plugin.ts";

/** Props a session row's context component receives. */
export type SessionContextProps = {
	readonly session: SessionId;
	readonly workspace: WorkspaceId;
	readonly name: string;
};

/** One contributed context for a session row. */
export type SessionContextEntry = {
	readonly id: string;
	readonly order: number;
	readonly component: ComponentType<SessionContextProps>;
};

/** Context entries a Threads row renders, ordered by `order`, ties in plugin order. */
export const ThreadsSessionContext = threadsWeb.registry<
	readonly SessionContextEntry[],
	readonly SessionContextEntry[]
>("session-context", { version: 1 });
