// The `mermaid_render` tool's card: the diagram drawn right in the transcript, with its title, code copy and a
// `Copy code` button. The call's result shows in place after the call.

import { Button, Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ToolCall, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { MermaidDiagram } from "./mermaid-diagram.tsx";
import { messages } from "./messages.ts";

/** The `mermaid_render` call's card. */
export const RENDER_CARD: ToolCard = {
	describe: () => ({ kind: "tool", verb: messages.message("cardRendered") }),
	running: () => ({ kind: "tool", verb: messages.message("cardRendering") }),
	hasResult: (call) => call.status === "done",
	result: ({ call }) => <Rendered call={call} />,
};

/** The rendered diagram in the transcript. */
function Rendered({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const [copied, setCopied] = useState(false);
	const code = codeOf(call);
	if (code === undefined || code.trim() === "") return null;
	const title = stringOf(call, "title");
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(code);
			setCopied(true);
			setTimeout(() => setCopied(false), 1600);
		} catch {
			setCopied(false);
		}
	};
	return (
		<div
			data-mermaid-card=""
			style={{
				display: "flex",
				flexDirection: "column",
				gap: 6,
				padding: 8,
				border: "1px solid var(--color-border, #d0d0d0)",
				borderRadius: 8,
				marginTop: 6,
			}}
		>
			{title === undefined ? null : <Text data-mermaid-card-title="">{title}</Text>}
			<div data-mermaid-card-drawn="">
				<MermaidDiagram source={code} label={title ?? t("diagramLabel")} />
			</div>
			<div>
				<Button density="compact" hierarchy="tertiary" data-mermaid-card-copy="" onClick={() => void copy()}>
					{copied ? t("copied") : t("copyCode")}
				</Button>
			</div>
		</div>
	);
}

/** A call's Mermaid source: its arguments' `code`, else its live details' `code`. */
function codeOf(call: ToolCall): string | undefined {
	return stringOf(call, "code");
}

/** String argument `key` of a call, from its arguments or its live details. */
function stringOf(call: ToolCall, key: "code" | "title"): string | undefined {
	if (call.args.kind === "object") {
		const value = call.args.value[key];
		if (typeof value === "string") return value;
	}
	const details = call.details;
	if (details !== null && typeof details === "object" && !Array.isArray(details)) {
		const value = (details as Record<string, unknown>)[key];
		if (typeof value === "string") return value;
	}
	return undefined;
}
