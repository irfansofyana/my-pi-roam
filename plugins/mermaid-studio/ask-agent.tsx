// "Ask the agent" beside the chat: a press puts a mention of the diagram into the chat's message box, where the person
// goes on writing. Sent, the mention brings the agent the diagram as it is then (`thingMention` in `web.tsx`, `worker.ts`).

import { Button } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { thingMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { type DiagramId, DiagramKind } from "./contract.ts";
import { messages } from "./messages.ts";

type Box = Pick<ComposerButtonProps, "insert" | "focus">;

/** The message box of each session's own conversation, while it is on the page. */
const boxes = new Map<SessionId, Box>();
const followers = new Set<() => void>();
const follow = (changed: () => void) => {
	followers.add(changed);
	return () => followers.delete(changed);
};
const tell = () => {
	for (const changed of followers) changed();
};

/** Draws nothing: tells `AskAgent` where the message box is (a subagent's has its own, which is left alone). */
export function AskSlot({ where, insert, focus }: ComposerButtonProps) {
	const { session, conversation } = where;
	return session === undefined || conversation === undefined ? null : (
		<Registered conversation={conversation} focus={focus} insert={insert} session={session} />
	);
}

function Registered({
	session,
	conversation,
	insert,
	focus,
}: Box & { readonly session: SessionId; readonly conversation: string }) {
	const agent = useSessionAgent(session, ["main"]);
	const main = agent.kind === "ready" && agent.held.data.main === conversation;
	const latest = useRef<Box>({ insert, focus });
	latest.current = { insert, focus };
	useEffect(() => {
		if (!main) return;
		const box: Box = {
			insert: (value) => latest.current.insert(value),
			focus: () => latest.current.focus(),
		};
		boxes.set(session, box);
		tell();
		return () => {
			if (boxes.get(session) !== box) return;
			boxes.delete(session);
			tell();
		};
	}, [main, session]);
	return null;
}

/** The button: nothing where the chat has no message box (a reader who can't write there). */
export function AskAgent({
	session,
	diagram,
	name,
}: {
	readonly session: SessionId;
	readonly diagram: DiagramId;
	readonly name: string;
}) {
	const { t } = useMessages(messages);
	const box = useSyncExternalStore(follow, () => boxes.get(session));
	const [added, setAdded] = useState(false);
	useEffect(() => {
		if (!added) return;
		const timer = setTimeout(() => setAdded(false), 2_000);
		return () => clearTimeout(timer);
	}, [added]);
	if (box === undefined) return null;
	return (
		<Button
			data-mermaid-ask-agent=""
			density="compact"
			hierarchy="tertiary"
			onClick={() => {
				const subject = { workspace: session, thing: diagram };
				const type = thingMentionType(DiagramKind).name;
				box.insert([{ kind: "mention", id: crypto.randomUUID(), label: name, type, subject }, " "]);
				box.focus();
				setAdded(true);
			}}
			title={t("askAgentHint")}
		>
			{added ? t("askAgentAdded") : t("askAgent")}
		</Button>
	);
}
