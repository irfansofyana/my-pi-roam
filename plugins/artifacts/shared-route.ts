// The address of a shared page's own screen (`shared-view.tsx`): its slug.

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/**
 * A shared page's piece of the address: its slug and nothing below it. None is the screen saying nothing is shared
 * there, which is also where an address that carries no slug ends up.
 */
export const SharedPageRoute: RouteShape<string | undefined> = {
	parse: ([slug, ...rest]) =>
		slug === undefined || (rest.length === 0 && /^[a-z2-7]{12}$/.test(slug)) ? { value: slug, inner: [] } : undefined,
	format: (slug) => (slug === undefined ? [] : [slug]),
};
