// The studio's side pane in a session: the studio for one diagram (its piece is a diagram's id) beside the chat, so
// the person keeps talking while seeing the diagram; without a piece, the diagrams the reader sees there and a button
// making one in the root place (Global).

import { Button, Text } from "@earendil-works/elanor-react";
import { compareNames, mayMake, PI_WORKSPACE, type SessionId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	DrawIcon,
	ErrorLine,
	NotAvailable,
	useAction,
	useMakeIn,
	useMessages,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type DiagramId, DiagramKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { Studio } from "./studio.tsx";

/** What a diagram's hold reads: nothing (the studio follows the diagram's live text by itself). */
const NOTHING = [] as const;

/** The pane: a diagram's studio, else the diagrams to pick from. */
export function DiagramPaneView({ session, route }: SidePartProps<DiagramId | undefined>) {
	const diagram = route.value;
	if (diagram === undefined) return <DiagramPicker session={session} onPick={(id) => route.go(id)} />;
	return <DiagramPaneDiagram key={diagram} session={session} diagram={diagram} onBack={() => route.go(undefined)} />;
}

/** The diagrams the reader sees from this session, and New diagram. */
function DiagramPicker({
	session,
	onPick,
}: {
	readonly session: SessionId;
	readonly onPick: (diagram: DiagramId) => void;
}) {
	const { t } = useMessages(messages);
	const diagrams = useThings(session, { kind: DiagramKind });
	const pi = useWorkspace(PI_WORKSPACE, ["info", "makes"]);
	const rootId = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	const canMake = pi.kind === "ready" && mayMake(pi.held.data.makes, DiagramKind);
	const make = useMakeIn();
	const action = useAction();
	const rows = diagrams.kind === "ready" ? [...diagrams.rows].sort(compareNames) : undefined;
	return (
		<div
			data-mermaid-side-picker=""
			style={{
				display: "flex",
				flexDirection: "column",
				gap: 8,
				padding: 12,
				height: "100%",
				boxSizing: "border-box",
				overflow: "auto",
			}}
		>
			<Text data-mermaid-side-title="">{t("pickTitle")}</Text>
			<Text>{t("pickHint")}</Text>
			{diagrams.kind === "unavailable" ? <NotAvailable /> : null}
			{diagrams.kind === "failed" ? <ErrorLine text={diagrams.error} /> : null}
			{rows === undefined ? null : rows.length === 0 ? (
				<Text>{t("noDiagrams")}</Text>
			) : (
				rows.map((row) => (
					<Button
						key={row.thing}
						hierarchy="tertiary"
						iconStart={<DrawIcon />}
						data-mermaid-picker-row={row.thing}
						onClick={() => onPick(row.thing as DiagramId)}
					>
						{row.name}
					</Button>
				))
			)}
			{canMake && rootId !== undefined ? (
				<Button
					iconStart={<AddIcon />}
					pending={action.pending}
					data-mermaid-picker-new=""
					onClick={async () => {
						const done = await action.run((ctx) =>
							make(rootId, DiagramKind, { name: t("newDiagramName"), input: { code: "" } }, ctx),
						);
						if (done.kind === "done") onPick(done.value.thing as DiagramId);
					}}
				>
					{t("newDiagram")}
				</Button>
			) : null}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** One diagram's studio beside the chat. */
function DiagramPaneDiagram({
	session,
	diagram,
	onBack,
}: {
	readonly session: SessionId;
	readonly diagram: DiagramId;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(messages);
	const hold = useThing(DiagramKind, session, diagram, NOTHING);
	return (
		<div
			data-mermaid-side-diagram={diagram}
			style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}
		>
			<div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 8px" }}>
				<Button hierarchy="tertiary" density="compact" data-mermaid-back="" onClick={onBack}>
					{t("backToList")}
				</Button>
			</div>
			<div data-mermaid-side-body="" style={{ flex: 1, minHeight: 0 }}>
				{hold.kind === "loading" ? <Text>{t("loading")}</Text> : null}
				{hold.kind === "unavailable" ? <NotAvailable /> : null}
				{hold.kind === "failed" ? <ErrorLine text={hold.error} /> : null}
				{hold.kind === "ready" ? <Studio read={hold.held.can.read} write={hold.held.can.write} /> : null}
			</div>
		</div>
	);
}
