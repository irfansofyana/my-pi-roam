// The page's side pane in a session: one page's source in a sandboxed frame beside the chat, or without a page, the
// pages the reader sees from here, each opening in place, and New page making one in the root place (Global).

import { Button, IconButton } from "@earendil-works/elanor-react";
import { compareNames, mayMake, PI_WORKSPACE, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ArrowBackIcon,
	DescriptionIcon,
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
import { useEffect, useState } from "react";
import styles from "./artifacts.module.css";
import { type PageId, PageKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { downloadSource, PageFrame } from "./page-frame.tsx";

/** What a page's hold reads: nothing; the pane asks for the source itself. */
const NOTHING = [] as const;

/** How often the pane asks for the page's newest source while it shows it. */
const POLL_MS = 3000;

/** The pane: one page's frame, else the pages to pick from. */
export function SidePaneView({ session, route }: SidePartProps<PageId | undefined>) {
	const page = route.value;
	if (page === undefined) return <PagePicker session={session} onPick={(id) => route.go(id)} />;
	return <PageBeside key={page} session={session} page={page} onBack={() => route.go(undefined)} />;
}

/** The pages the reader sees from this session, and New page. */
function PagePicker({ session, onPick }: { readonly session: SessionId; readonly onPick: (page: PageId) => void }) {
	const { t } = useMessages(messages);
	const pages = useThings(session, { kind: PageKind });
	const pi = useWorkspace(PI_WORKSPACE, ["info", "makes"]);
	const rootId = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	const canMake = pi.kind === "ready" && mayMake(pi.held.data.makes, PageKind);
	const make = useMakeIn();
	const action = useAction();
	const rows = pages.kind === "ready" ? [...pages.rows].sort(compareNames) : undefined;
	return (
		<div className={styles.pane} data-artifacts-side-picker="">
			<div className={styles.paneHead}>
				<div className={styles.paneTitleRow}>
					<span className={styles.mark}>
						<DescriptionIcon />
					</span>
					<span className={styles.title}>{t("pickTitle")}</span>
					<span className={styles.spacer} />
					{canMake && rootId !== undefined ? (
						<Button
							density="compact"
							iconStart={<AddIcon />}
							pending={action.pending}
							data-artifacts-picker-new=""
							onClick={async () => {
								const done = await action.run((ctx) =>
									make(
										rootId as WorkspaceId,
										PageKind,
										{ name: t("newPageName"), input: { source: "" } },
										ctx,
									),
								);
								if (done.kind === "done") onPick(done.value.thing as PageId);
							}}
						>
							{t("newPage")}
						</Button>
					) : null}
				</div>
				<div className={styles.paneHint}>{t("pickHint")}</div>
			</div>
			<div className={styles.paneList}>
				{pages.kind === "unavailable" ? <NotAvailable /> : null}
				{pages.kind === "failed" ? <ErrorLine text={pages.error} /> : null}
				{rows === undefined ? null : rows.length === 0 ? (
					<div className={styles.paneEmpty} data-artifacts-empty-list="">
						{t("noPages")}
					</div>
				) : (
					rows.map((row) => (
						<button
							type="button"
							key={row.thing}
							className={styles.row}
							data-artifacts-row=""
							onClick={() => onPick(row.thing as PageId)}
						>
							<DescriptionIcon />
							<span className={styles.rowName}>{row.name}</span>
						</button>
					))
				)}
				<ErrorLine text={action.error} />
			</div>
		</div>
	);
}

/** One page's source, drawn beside the chat, and edited there. */
function PageBeside({
	session,
	page,
	onBack,
}: {
	readonly session: SessionId;
	readonly page: PageId;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(messages);
	const hold = useThing(PageKind, session, page, NOTHING);
	const pages = useThings(session, { kind: PageKind });
	const name = pages.kind === "ready" ? accepted(pages.rows.find((row) => row.thing === page)?.name) : undefined;
	const action = useAction();
	const [shown, setShown] = useState<{ source: string; version: number } | undefined>(undefined);
	const [editing, setEditing] = useState<string | undefined>(undefined);
	const [versions, setVersions] = useState<readonly number[]>([]);
	const read = hold.kind === "ready" ? hold.held.can.read : undefined;
	const write = hold.kind === "ready" ? hold.held.can.write : undefined;

	// The newest source is asked for while the pane shows the page: a save by an agent reaches it within a poll,
	// without a reload. The revisions live in a table, not in the thing's live state, so there is nothing to follow.
	const load = async (): Promise<{ source: string; version: number } | undefined> => {
		if (read === undefined) return undefined;
		const done = await action.overlap((ctx) => read.readSource({}, ctx));
		return done.kind === "done" ? done.value : undefined;
	};
	const save = async (): Promise<void> => {
		if (write === undefined || editing === undefined) return;
		const done = await action.run((ctx) =>
			write?.writeSource(
				{ source: editing, ...(shown === undefined ? {} : { expectedVersion: shown.version }) },
				ctx,
			),
		);
		if (done.kind !== "done") return;
		setShown({ source: editing, version: done.value.version });
		setEditing(undefined);
	};
	// Makes a kept revision current again, then redraws on the new one.
	const restore = async (version: number): Promise<void> => {
		if (write === undefined) return;
		const done = await action.run((ctx) => write.restore({ version }, ctx));
		if (done.kind !== "done") return;
		const next = await load();
		if (next !== undefined) setShown(next);
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: the fetch follows the page, not the reference's identity.
	useEffect(() => {
		setShown(undefined);
		setEditing(undefined);
		setVersions([]);
		let stopped = false;
		const tick = async () => {
			const next = await load();
			if (stopped || next === undefined) return;
			setShown((now) => (now !== undefined && now.version === next.version ? now : next));
		};
		// One call at a time: a second one in the same visit answers "busy".
		void (async () => {
			await tick();
			if (read === undefined) return;
			const done = await action.overlap((ctx) => read.revisions({}, ctx));
			if (!stopped && done.kind === "done") setVersions(done.value.map((row) => row.version));
		})();
		const timer = setInterval(() => void tick(), POLL_MS);
		return () => {
			stopped = true;
			clearInterval(timer);
		};
	}, [page, session]);

	const title = name ?? t("paneTitle");
	return (
		<div className={styles.pane} data-artifacts-side-page={page}>
			<div className={styles.paneHead}>
				<div className={styles.paneTitleRow}>
					<IconButton
						aria-label={t("backToList")}
						density="compact"
						hierarchy="tertiary"
						data-artifacts-back=""
						onClick={onBack}
					>
						<ArrowBackIcon />
					</IconButton>
					<span className={styles.title}>{title}</span>
					<span className={styles.spacer} />
					{shown === undefined ? null : versions.length > 1 && write !== undefined ? (
						<select
							className={styles.version}
							aria-label={t("version")}
							data-artifacts-versions=""
							value={shown.version}
							onChange={(event) => void restore(Number(event.target.value))}
						>
							{versions.map((version) => (
								<option key={version} value={version}>
									v{version}
								</option>
							))}
						</select>
					) : (
						<span className={styles.version}>v{shown.version}</span>
					)}
					{editing === undefined ? (
						<>
							<Button
								density="compact"
								hierarchy="tertiary"
								data-artifacts-edit=""
								disabled={write === undefined || shown === undefined}
								onClick={() => setEditing(shown?.source ?? "")}
							>
								{t("edit")}
							</Button>
							<Button
								density="compact"
								hierarchy="tertiary"
								data-artifacts-download=""
								disabled={shown === undefined}
								onClick={() => {
									if (shown !== undefined) downloadSource(title, shown.source);
								}}
							>
								{t("download")}
							</Button>
						</>
					) : (
						<>
							<Button
								density="compact"
								hierarchy="primary"
								pending={action.pending}
								data-artifacts-save=""
								onClick={() => void save()}
							>
								{t("save")}
							</Button>
							<Button
								density="compact"
								hierarchy="tertiary"
								data-artifacts-cancel=""
								onClick={() => setEditing(undefined)}
							>
								{t("cancel")}
							</Button>
						</>
					)}
					<Button
						density="compact"
						hierarchy="tertiary"
						pending={action.pending}
						data-artifacts-refresh=""
						onClick={() => {
							void load().then((next) => {
								if (next !== undefined) setShown(next);
							});
						}}
					>
						{t("refresh")}
					</Button>
				</div>
			</div>
			<div className={styles.paneBody}>
				{editing !== undefined ? (
					<textarea
						className={styles.editor}
						data-artifacts-editor=""
						value={editing}
						onChange={(event) => setEditing(event.target.value)}
					/>
				) : shown === undefined ? (
					<div className={styles.paneEmpty}>{t("loading")}</div>
				) : (
					<PageFrame source={shown.source} title={title} />
				)}
				<ErrorLine text={action.error} />
			</div>
		</div>
	);
}

/** `name` when it is a name, not nothing. */
function accepted(name: string | undefined): string | undefined {
	return name === undefined || name.trim() === "" ? undefined : name;
}
