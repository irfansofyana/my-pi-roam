// The studio's side pane in a session: the studio for one diagram (its piece is a diagram's id) beside the chat, so
// the person keeps talking while seeing the diagram; without a piece, the diagrams the reader sees there, each with
// Rename and Delete like a file, and New diagram making one in the root place (Global).

import { Button, IconButton } from "@earendil-works/elanor-react";
import {
	compareNames,
	mayMake,
	PI_WORKSPACE,
	type SessionId,
	type ThingListRow,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ArrowBackIcon,
	CheckIcon,
	CloseIcon,
	DeleteIcon,
	DrawIcon,
	EditIcon,
	ErrorLine,
	Menu,
	MoreHorizIcon,
	NotAvailable,
	useAction,
	useLocate,
	useMakeIn,
	useMessages,
	usePopup,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { AskAgent } from "./ask-agent.tsx";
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
						<DiagramRow
							key={row.thing}
							row={row}
							home={row.from ?? session}
							onPick={() => onPick(row.thing as DiagramId)}
						/>
					))
				)}
				<ErrorLine text={action.error} />
			</div>
		</div>
	);
}

/** One diagram's row: opens its studio; its menu renames it or deletes it (like a file's). */
function DiagramRow({
	row,
	home,
	onPick,
}: {
	readonly row: ThingListRow;
	readonly home: WorkspaceId;
	readonly onPick: () => void;
}) {
	const { t } = useMessages(messages);
	const workspace = useWorkspace(home, []);
	const rename = workspace.kind === "ready" ? workspace.held.can.rename : undefined;
	const move = workspace.kind === "ready" ? workspace.held.can.move : undefined;
	const action = useAction();
	const [draft, setDraft] = useState<string | undefined>(undefined);
	const [confirming, setConfirming] = useState(false);
	const save = async () => {
		if (rename === undefined || draft === undefined) return;
		const name = draft.trim();
		if (name === "" || name === row.name) {
			setDraft(undefined);
			return;
		}
		const done = await action.run((ctx) => rename.renameThing({ thing: row.thing, name }, ctx));
		if (done.kind === "done") setDraft(undefined);
	};
	const remove = async () => {
		if (move === undefined) return;
		const done = await action.run((ctx) => move.removeThing({ thing: row.thing }, ctx));
		if (done.kind === "done") setConfirming(false);
	};
	if (draft !== undefined) {
		return (
			<form
				className={styles.paneRowLine}
				data-mermaid-rename-row={row.thing}
				onSubmit={(event) => {
					event.preventDefault();
					void save();
				}}
			>
				<DrawIcon />
				<RenameField value={draft} onChange={setDraft} onEscape={() => setDraft(undefined)} />
				<IconButton aria-label={t("rename")} density="compact" type="submit" data-mermaid-rename-save="">
					<CheckIcon />
				</IconButton>
				<IconButton
					aria-label={t("cancel")}
					density="compact"
					hierarchy="tertiary"
					onClick={() => setDraft(undefined)}
				>
					<CloseIcon />
				</IconButton>
				<ErrorLine text={action.error} />
			</form>
		);
	}
	if (confirming) {
		return (
			<div className={styles.paneRowLine} data-mermaid-delete-row={row.thing}>
				<span className={styles.paneRowName}>{t("confirmDelete", row.name)}</span>
				<Button density="compact" hierarchy="tertiary" onClick={() => setConfirming(false)}>
					{t("cancel")}
				</Button>
				<Button
					density="compact"
					semantic="negative"
					pending={action.pending}
					data-mermaid-delete-confirm=""
					onClick={() => void remove()}
				>
					{t("deleteDiagram")}
				</Button>
				<ErrorLine text={action.error} />
			</div>
		);
	}
	return (
		<div className={styles.paneRowWrap}>
			<button type="button" className={styles.paneRow} data-mermaid-picker-row={row.thing} onClick={onPick}>
				<DrawIcon />
				<span className={styles.paneRowName}>{row.name}</span>
			</button>
			{rename === undefined && move === undefined ? null : (
				<RowMenu
					thing={row.thing}
					canRename={rename !== undefined}
					canDelete={move !== undefined}
					onRename={() => {
						setConfirming(false);
						setDraft(row.name);
					}}
					onDelete={() => {
						setDraft(undefined);
						setConfirming(true);
					}}
				/>
			)}
		</div>
	);
}

/** The rename field: focused (its name selected) once it opens; Escape cancels. */
function RenameField({
	value,
	onChange,
	onEscape,
}: {
	readonly value: string;
	readonly onChange: (value: string) => void;
	readonly onEscape: () => void;
}) {
	const { t } = useMessages(messages);
	const box = useRef<HTMLInputElement>(null);
	useEffect(() => {
		const input = box.current;
		if (input === null) return;
		input.focus();
		input.select();
	}, []);
	return (
		<input
			ref={box}
			className={styles.renameInput}
			data-mermaid-rename-input=""
			aria-label={t("renameDiagram")}
			value={value}
			onChange={(event) => onChange(event.target.value)}
			onKeyDown={(event) => {
				if (event.key === "Escape") {
					event.preventDefault();
					onEscape();
				}
			}}
		/>
	);
}

/** A diagram row's ⋯ menu: Rename and Delete. */
function RowMenu({
	thing,
	canRename,
	canDelete,
	onRename,
	onDelete,
}: {
	readonly thing: string;
	readonly canRename: boolean;
	readonly canDelete: boolean;
	readonly onRename: () => void;
	readonly onDelete: () => void;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("more")}
						density="compact"
						hierarchy="tertiary"
						data-mermaid-row-menu={thing}
					/>
				}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup>
						{canRename ? (
							<Menu.Item icon={<EditIcon />} data-mermaid-rename="" onClick={onRename}>
								{t("rename")}
							</Menu.Item>
						) : null}
						{canDelete ? (
							<Menu.Item icon={<DeleteIcon />} data-mermaid-delete="" onClick={onDelete}>
								{t("deleteDiagram")}
							</Menu.Item>
						) : null}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** One diagram's studio beside the chat, with its name and its Rename / Delete menu. */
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
	const located = useLocate({ kind: "thing", workspace: session, thing: diagram });
	const row =
		located.kind === "ready" &&
		(located.placement === "here" || located.placement === "above" || located.placement === "hidden")
			? located.row
			: undefined;
	const home = row?.from ?? session;
	const workspace = useWorkspace(row === undefined ? undefined : home, []);
	const rename = workspace.kind === "ready" ? workspace.held.can.rename : undefined;
	const move = workspace.kind === "ready" ? workspace.held.can.move : undefined;
	const action = useAction();
	const [draft, setDraft] = useState<string | undefined>(undefined);
	const [confirming, setConfirming] = useState(false);
	const name = row?.name ?? t("paneTitle");
	const save = async () => {
		if (rename === undefined || draft === undefined) return;
		const next = draft.trim();
		if (next === "" || next === name) {
			setDraft(undefined);
			return;
		}
		const done = await action.run((ctx) => rename.renameThing({ thing: diagram, name: next }, ctx));
		if (done.kind === "done") setDraft(undefined);
	};
	const remove = async () => {
		if (move === undefined) return;
		const done = await action.run((ctx) => move.removeThing({ thing: diagram }, ctx));
		if (done.kind === "done") {
			setConfirming(false);
			onBack();
		}
	};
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
				{draft !== undefined ? (
					<form
						className={styles.paneRename}
						onSubmit={(event) => {
							event.preventDefault();
							void save();
						}}
					>
						<RenameField value={draft} onChange={setDraft} onEscape={() => setDraft(undefined)} />
						<IconButton aria-label={t("rename")} density="compact" type="submit" data-mermaid-rename-save="">
							<CheckIcon />
						</IconButton>
						<IconButton
							aria-label={t("cancel")}
							density="compact"
							hierarchy="tertiary"
							onClick={() => setDraft(undefined)}
						>
							<CloseIcon />
						</IconButton>
					</form>
				) : (
					<>
						<span className={styles.paneBackTitle} data-mermaid-diagram-name="">
							{name}
						</span>
						<span className={styles.spacer} />
						<AskAgent diagram={diagram} name={name} session={session} />
						{rename === undefined && move === undefined ? null : (
							<RowMenu
								thing={diagram}
								canRename={rename !== undefined}
								canDelete={move !== undefined}
								onRename={() => {
									setConfirming(false);
									setDraft(name);
								}}
								onDelete={() => {
									setDraft(undefined);
									setConfirming(true);
								}}
							/>
						)}
					</>
				)}
			</div>
			{confirming ? (
				<div className={styles.banner} data-mermaid-pane-delete-confirm="">
					<span>{t("confirmDelete", name)}</span>
					<span className={styles.spacer} />
					<Button density="compact" hierarchy="tertiary" onClick={() => setConfirming(false)}>
						{t("cancel")}
					</Button>
					<Button
						density="compact"
						semantic="negative"
						pending={action.pending}
						data-mermaid-delete-confirm=""
						onClick={() => void remove()}
					>
						{t("deleteDiagram")}
					</Button>
				</div>
			) : null}
			{action.error === undefined ? null : (
				<div className={styles.banner}>
					<ErrorLine text={action.error} />
				</div>
			)}
			<div className={styles.paneStudio} data-mermaid-side-body="">
				{hold.kind === "loading" ? <div className={styles.paneEmpty}>{t("loading")}</div> : null}
				{hold.kind === "unavailable" ? <NotAvailable /> : null}
				{hold.kind === "failed" ? <ErrorLine text={hold.error} /> : null}
				{hold.kind === "ready" ? <Studio read={hold.held.can.read} write={hold.held.can.write} /> : null}
			</div>
		</div>
	);
}
