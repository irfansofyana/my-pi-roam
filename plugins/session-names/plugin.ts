// The maker of the session names plugin's names: each is `session-names.<short>` (writing-plugins.md, step 1). A module
// of its own that imports nothing of the plugin's, so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names. */
export const sessionNamesPlugin = plugin("session-names");
