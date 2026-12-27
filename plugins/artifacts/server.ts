// The Artifacts plugin on the server: the page kind, registered so the things layer may make, link and delete pages.
// Its source, revisions and share state arrive with the store in the next step; the kind is declared here first so the
// plugin has a facet and `pi-roam plugin check` can see it.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { PageKind } from "./contract.ts";

export default defineFacet((host) => {
	thingServer(host, PageKind, {
		implement: () => ({}),
	});
});
