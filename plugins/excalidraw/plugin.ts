// The maker of the Excalidraw plugin's names: each is `excalidraw.<short>`. A module of its own that imports nothing of
// the plugin's, so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names. */
export const excalidrawPlugin = plugin("excalidraw");
