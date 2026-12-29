// The empty text of the message box: how to get the commands, and how to queue a message while a run goes on.

import type { Command } from "@earendil-works/pi-roam/v1/web";
import { useCommandKeys, useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { Composer, ComposerParts, type ComposerProps } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ComponentType } from "react";
import { wrap } from "./built-in.ts";
import { messages } from "./messages.ts";
import { useSessionNeedsMe } from "./waiting.tsx";

/** The key of Pi Roam that keeps a message until the run is over. A person can change it, so it is read here. */
const Queue: Command = {
	id: "pi.transcript.queue",
	title: messages.message("queue", ""),
	keys: ["alt+enter"],
};

/** A finger has no such key. */
const FINGER = "(pointer: coarse) and (not (any-pointer: fine))";

export const messageBox = wrap(
	Composer,
	(BuiltIn: ComponentType<ComposerProps>) =>
		function MessageBox(props: ComposerProps) {
			const { t } = useMessages(messages);
			const key = useCommandKeys(Queue);
			const parts = useRegistry(ComposerParts);
			const commands = [...(parts?.values() ?? [])].some(
				({ value }) => value.slot === "suggestions" && value.trigger.character === "/",
			);
			// A run that waits for an answer goes on with the next message, so there is nothing to queue for.
			const asks = useSessionNeedsMe(props.where.session);
			const queue = props.stop !== undefined && !asks && key !== null && !matchMedia(FINGER).matches;
			// The box of a subagent and of a chat between people says its own words. A new session has no commands yet.
			const words =
				props.placeholder !== undefined || props.where.session === undefined
					? props.placeholder
					: queue
						? t("queue", key)
						: commands
							? t("commands")
							: undefined;
			return <BuiltIn {...props} placeholder={words} />;
		},
);
