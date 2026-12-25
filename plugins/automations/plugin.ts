// The maker of the plugin's names: each is `automations.<short>`. A module of its own that imports nothing of the
// plugin's, so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the automations plugin's names. */
export const automationsPlugin = plugin("automations");
