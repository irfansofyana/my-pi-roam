// The maker of the Todos plugin's names on the page (`/v1/web`'s `plugin`): its page slots (`todos.collapsed`). A
// module of its own, so every page file declaring one imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1/web";

/** The maker of the plugin's names on the page. */
export const todosWeb = plugin("todos");
