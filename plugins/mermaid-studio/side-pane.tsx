// The studio's side pane in a session: the studio for one diagram (its piece is a diagram's id) beside the chat, so
// the person keeps talking while seeing the diagram; without a piece, the diagrams the reader sees there and a button
// making one in the root place (Global).

import { Button, IconButton, Text } from "@earendil-works/elanor-react";
import { compareNames, mayMake, PI_WORKSPACE, type SessionId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ArrowBackIcon,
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
import styles from "./mermaid.module.css";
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
		<div className={styles.pane} data-mermaid-side-picker="">
			<div className={styles.paneHead}>
				<div className={styles.paneTitleRow}>
					<span className={styles.mark}>
						<DrawIcon />
					</span>
					<span className={styles.title}>{t("pickTitle")}</span>
					<span className={styles.spacer} />
					{canMake && rootId !== undefined ? (
						<Button
							density="compact"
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
				</div>
				<div className={styles.paneHint}>{t("pickHint")}</div>
			</div>
			<div className={styles.paneList}>
				{diagrams.kind === "unavailable" ? <NotAvailable /> : null}
				{diagrams.kind === "failed" ? <ErrorLine text={diagrams.error} /> : null}
				{rows === undefined ? null : rows.length === 0 ? (
					<div className={styles.paneEmpty} data-mermaid-empty-list="">
						{t("noDiagrams")}
					</div>
				) : (
					rows.map((row) => (
						<button
							key={row.thing}
							type="button"
							className={styles.paneRow}
							data-mermaid-picker-row={row.thing}
							onClick={() => onPick(row.thing as DiagramId)}
						>
							<DrawIcon />
							<span className={styles.paneRowName}>{row.name}</span>
						</button>
					))
				)}
				<ErrorLine text={action.error} />
			</div>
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
		<div className={styles.paneDiagram} data-mermaid-side-diagram={diagram}>
			<div className={styles.paneBack}>
				<IconButton
					aria-label={t("backToList")}
					density="compact"
					hierarchy="tertiary"
					data-mermaid-back=""
					onClick={onBack}
				>
					<ArrowBackIcon />
				</IconButton>
				<span className={styles.paneBackTitle}>{t("pickTitle")}</span>
			</div>
			<div className={styles.paneStudio} data-mermaid-side-body="">
				{hold.kind === "loading" ? <Text>{t("loading")}</Text> : null}
				{hold.kind === "unavailable" ? <NotAvailable /> : null}
				{hold.kind === "failed" ? <ErrorLine text={hold.error} /> : null}
				{hold.kind === "ready" ? <Studio read={hold.held.can.read} write={hold.held.can.write} /> : null}
			</div>
		</div>
	);
}
