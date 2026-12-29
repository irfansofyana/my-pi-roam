// Puts a component of the look around a built-in one of Pi Roam.
//
// Some tokens give a replacement the built-in component (`BuiltIn`), others do not. For those it is read from
// `Components` when the page has it, before the look replaces it. If a token goes away in a new Pi Roam, nothing is
// replaced and the page is Pi Roam's own.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { contribute, until } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import type { ComponentEntry, ComponentToken } from "@earendil-works/pi-roam/v1/web/kit";
import type { ComponentType } from "react";
import { lookPlugin } from "./plugin.ts";

export type Wrap = {
	readonly name: string;
	readonly entry: (builtIn: ComponentType<never>) => ComponentEntry;
};

/** `make` gets the built-in component of `token` and gives the one that stands in its place. */
export function wrap<Props>(
	token: ComponentToken<Props>,
	make: (BuiltIn: ComponentType<Props>) => ComponentType<Props>,
): Wrap {
	return {
		name: token.name,
		// Registered for this token, so with its props.
		entry: (builtIn) => componentOf(token, make(builtIn as unknown as ComponentType<Props>), { replaces: true }),
	};
}

export function wrapBuiltIns(host: FacetHost<PiRoamPrincipal>, wraps: readonly Wrap[]): void {
	for (const { name, entry } of wraps)
		contribute(host, lookPlugin.id(`around-${name.replace(/^.*\./, "")}`), (self) => {
			const components = self.registry(Components);
			const parts = self.writable<readonly ComponentEntry[]>([]);
			self.contribute(Components, parts);
			self.onLive(async (ctx) => {
				const all = await until(components, (known) => known.has(name), ctx);
				const found = all.get(name);
				if (found !== undefined) parts.set([entry(found.value.component)]);
			});
		});
}
