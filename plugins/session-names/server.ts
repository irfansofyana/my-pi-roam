// The session names plugin on the server: `SessionNaming`, which renames a session as the server does, only while its
// name is still the one its worker expects.

import {
	allow,
	type Ctx,
	constant,
	defineFacet,
	deny,
	type PiRoamPrincipal,
	type Reference,
	until,
	Workspace,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionNaming } from "./own.ts";

/** How long a new session gets to take its first message's name. */
const NAMED_WAIT_MS = 3_000;

export default defineFacet((host) => {
	host.serve(
		SessionNaming,
		({ session }, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const read = <T>(
				use: (ref: Reference<typeof Workspace>, server: Ctx<PiRoamPrincipal>) => Promise<T>,
				ctx: Ctx<PiRoamPrincipal>,
			) =>
				runtime.value.host.root(async (server) => {
					const ref = await server.get(Workspace, { workspace: session });
					try {
						return await use(ref, server);
					} finally {
						ref.release();
					}
				}, ctx);
			return {
				named: ({ name, wait }, ctx) =>
					read(async (ref, server) => {
						if (!wait) return ref.info.value.name === name;
						const waiting = withCancel(server);
						const timer = setTimeout(() => waiting.cancel(new Error("session-names: not named")), NAMED_WAIT_MS);
						try {
							await until(ref.info, (info) => info.name === name, waiting.context);
							return true;
						} catch {
							// The caller's own end is its error; the time running out is an answer.
							server.abortSignal?.throwIfAborted();
							return false;
						} finally {
							clearTimeout(timer);
							waiting.cancel(new Error("session-names: answered"));
						}
					}, ctx),
				// The read of the name and the rename are two steps, as in Pi Roam's own first naming.
				rename: ({ from, to }, ctx) =>
					read(async (ref, server) => {
						if (ref.info.value.name !== from) return false;
						await withTicks(ref, "rename")!.setName({ name: to }, server);
						return true;
					}, ctx),
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("session-names: the session's own worker only"),
				),
		},
	);
});
