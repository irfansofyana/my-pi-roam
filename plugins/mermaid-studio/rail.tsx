// The coding rail's Mermaid section: the diagrams in the root place (Global), each row opening its studio, and a
// button making a new one there. It sits below Places (order 60) in the rail's body.

import { Button } from "@earendil-works/elanor-react";
import { compareNames, mayMake, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	DrawIcon,
	ErrorLine,
	useAction,
	useLinks,
	useMakeIn,
	useMessages,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import { DiagramKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { mermaidStudioPlugin } from "./plugin.ts";

/** The rail's Mermaid section (below Places). */
export const MERMAID_RAIL_SECTION: CodingRailSection = {
	slot: "body",
	part: mermaidStudioPlugin.id("rail"),
	title: messages.message("railTitle"),
	order: 60,
	component: MermaidRailSection,
};

/** The Mermaid section: the diagrams at Pi, then New diagram for a maker there. */
function MermaidRailSection() {
	const diagrams = useThings(PI_WORKSPACE, { kind: DiagramKind });
	const pi = useWorkspace(PI_WORKSPACE, ["info", "makes"]);
	const links = useLinks();
	const rootId = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	const canMake = pi.kind === "ready" && mayMake(pi.held.data.makes, DiagramKind);
	const rows = diagrams.kind === "ready" ? [...diagrams.rows].sort(compareNames) : undefined;
	return (
		<div data-mermaid-rail="" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
			{diagrams.kind === "failed" ? <ErrorLine text={diagrams.error} /> : null}
			{rows?.map((row) => (
				<a
					key={row.thing}
					data-mermaid-rail-row={row.thing}
					href={
						rootId === undefined ? undefined : links.href({ kind: "thing", workspace: rootId, thing: row.thing })
					}
					onClick={(event) => {
						if (rootId === undefined) return;
						event.preventDefault();
						links.open({ kind: "thing", workspace: rootId, thing: row.thing });
					}}
					style={{
						display: "flex",
						alignItems: "center",
						gap: 8,
						padding: "4px 8px",
						color: "inherit",
						textDecoration: "none",
						borderRadius: 6,
					}}
				>
					<DrawIcon />
					<span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.name}</span>
				</a>
			))}
			{canMake && rootId !== undefined ? <NewDiagramButton rootId={rootId} /> : null}
		</div>
	);
}

/** New diagram: makes an empty diagram in the root place and opens its studio. */
function NewDiagramButton({ rootId }: { readonly rootId: WorkspaceId }) {
	const { t } = useMessages(messages);
	const make = useMakeIn();
	const action = useAction();
	const links = useLinks();
	return (
		<Button
			hierarchy="tertiary"
			iconStart={<AddIcon />}
			pending={action.pending}
			data-mermaid-new=""
			onClick={async () => {
				const done = await action.run((ctx) =>
					make(rootId, DiagramKind, { name: t("newDiagramName"), input: { code: "" } }, ctx),
				);
				if (done.kind === "done") links.open({ kind: "thing", workspace: rootId, thing: done.value.thing });
			}}
		>
			{t("newDiagram")}
		</Button>
	);
}
