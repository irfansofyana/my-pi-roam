// One page, wherever it shows (the pane beside a chat, its own page): its bar (title, version, Edit, Share, More) over its
// body. A Markdown page is its live text; an HTML page is its newest revision in a frame, edited as source. Picking an
// older version only shows it; Restore makes it the newest, as a new version.

import { Button, IconButton } from "@earendil-works/elanor-react";
import type { Static, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ConfirmPopover,
	DownloadIcon,
	EditIcon,
	ErrorLine,
	type Held,
	Menu,
	MoreHorizIcon,
	useAction,
	useCollabText,
	useErrorText,
	useMessages,
	usePageSlot,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import styles from "./artifacts.module.css";
import { editorCaret, sourceShown } from "./caret.ts";
import { type PageId, type PageKind, PageText, type RevisionRow } from "./contract.ts";
import { Drafts, JustMade } from "./contract.web.ts";
import { MarkdownPage, Rendered, type Tick, type Typing } from "./markdown-page.tsx";
import { messages } from "./messages.ts";
import { useToProject } from "./move-to-project.ts";
import { downloadSource, type PageAccess, PageFrame } from "./page-frame.tsx";
import { type NamedBy, PageTitle, useRename } from "./page-title.tsx";
import { SharePanel } from "./share-panel.tsx";

/** What a page's hold follows: its format and its newest version. */
export const PAGE_READ = ["now"] as const;

/** A page held as its views need it. */
export type HeldPage = Held<typeof PageKind.contract, typeof PAGE_READ>;

/**
 * Page `page` as `held` from `at`, named `title`, which the bar leaves out where the window names it (`named`); `lead`
 * goes before the title, `ask` before the page's own buttons. `shown` is an older version, or none for the newest.
 */
export function PageBody({
	at,
	page,
	held,
	title,
	named = false,
	lead,
	ask,
	shown,
	onShow,
}: {
	readonly at: WorkspaceId;
	readonly page: PageId;
	readonly held: HeldPage;
	readonly title: string;
	readonly named?: boolean;
	readonly lead?: ReactNode;
	readonly ask?: ReactNode;
	readonly shown: number | undefined;
	readonly onShow: (version: number | undefined) => void;
}) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const { read, write } = held.can;
	const { format, version: newest, share } = held.data.now;
	const markdown = format === "markdown";
	const text = useCollabText(PageText, markdown ? read : undefined, markdown ? write : undefined);
	const action = useAction();
	const toProject = useToProject(at, page);
	const [typing, setTyping] = useState<Typing>();
	// Typing as the page looks is what a press gives, unless this page can't be typed in so.
	const [plain, setPlain] = useState(false);
	const type = (at: number) => setTyping({ at, as: plain ? "source" : "page" });
	const body = useRef<HTMLDivElement>(null);
	const [draft, setDraft] = usePageSlot(Drafts, page);
	const rename = useRename(at, page);
	// `new`: the page was just made, so its text is typed in right after its name.
	const [naming, setNaming] = useState<"new" | "again">();
	const [sharing, setSharing] = useState(false);
	const older = shown !== undefined && shown !== newest ? shown : undefined;
	const versions = useVersions(read, newest);
	const writable = markdown ? text.kind === "open" && text.writable && write !== undefined : write !== undefined;
	const editing = older === undefined && writable && (markdown ? typing !== undefined : draft !== null);
	const dirty = draft !== null && draft.source !== draft.was;
	// Someone saved since the draft was taken: saving it then says so, and goes on top of theirs.
	const movedOn = draft !== null && newest > draft.from && !action.pending;

	// A page just made opens to be named, then typed in.
	const [made, setMade] = usePageSlot(JustMade);
	const begin = useEffectEvent(() => {
		setMade(null);
		if (rename === undefined) type(0);
		else setNaming("new");
	});
	const beginning = made === page && writable && rename !== "loading";
	useEffect(() => {
		if (beginning) begin();
	}, [beginning]);
	const onNamed = (by: NamedBy) => {
		setNaming(undefined);
		if (naming === "new" && by === "key") type(0);
	};

	// Leaving the editor any way, Done or another view, keeps what was typed as a version.
	const keep = useEffectEvent(() => {
		if (write !== undefined) void action.overlap((ctx) => write.keep({}, ctx));
	});
	const typed = markdown && editing;
	useEffect(() => {
		if (!typed) return;
		return () => keep();
	}, [typed]);

	// So does leaving the page after ticking its tasks.
	const ticked = useRef(false);
	useEffect(
		() => () => {
			if (ticked.current) keep();
		},
		[],
	);
	const tick: Tick = async (at, done) => {
		if (write === undefined || text.kind !== "open") return false;
		const taken = await action.overlap(async (ctx) => {
			await text.session.flush();
			await write.tick({ ...at, done }, ctx);
		});
		if (taken.kind === "done") ticked.current = true;
		return taken.kind === "done";
	};

	const edit = async () => {
		if (markdown) {
			const page = body.current?.querySelector<HTMLElement>("[data-artifacts-markdown]");
			return type(page && text.kind === "open" ? sourceShown(page, text.session.text.toString()) : 0);
		}
		if (read === undefined) return;
		const done = await action.run((ctx) => read.readSource({}, ctx));
		if (done.kind === "done") {
			const { source, version } = done.value;
			setDraft({ source, was: source, from: version });
		}
	};
	const finish = async () => {
		if (markdown) {
			// Every edit is the owner's first; one refused for good says why under the editor, and Done stays.
			if (text.kind !== "open") return;
			if ((await action.run(() => text.session.flush())).kind === "done") setTyping(undefined);
			return;
		}
		if (write === undefined || draft === null) return;
		const done = await action.run((ctx) =>
			write.writeSource({ source: draft.source, expectedVersion: movedOn ? newest : draft.from }, ctx),
		);
		// Refused (someone saved meanwhile): the words typed stay, with the reason under them.
		if (done.kind === "done") setDraft(null);
	};
	const restore = async (version: number) => {
		if (write === undefined) return;
		if ((await action.run((ctx) => write.restore({ version }, ctx))).kind === "done") onShow(undefined);
	};
	const download = async () => {
		if (read === undefined) return;
		const done = await action.run((ctx) => read.readSource(older === undefined ? {} : { version: older }, ctx));
		if (done.kind === "done") downloadSource(title, done.value.source, done.value.format);
	};

	return (
		<>
			<header className={styles.bar}>
				{lead}
				<PageTitle
					page={page}
					title={title}
					rename={rename}
					naming={naming !== undefined}
					hidden={named}
					onName={() => setNaming("again")}
					onNamed={onNamed}
				/>
				{editing ? null : versions.length > 1 ? (
					<select
						className={styles.version}
						aria-label={t("version")}
						data-artifacts-versions=""
						value={older ?? newest}
						onChange={(event) => {
							const picked = Number(event.target.value);
							onShow(picked === newest ? undefined : picked);
						}}
					>
						{versions.map(({ version, writtenAt }) => (
							<option key={version} value={version}>
								{`v${version} · ${version === newest ? t("newest") : WHEN.format(writtenAt)}`}
							</option>
						))}
					</select>
				) : (
					<span className={styles.version}>{`v${newest}`}</span>
				)}
				{editing ? (
					<>
						{markdown ? (
							plain || typing === undefined ? null : (
								<Button
									density="compact"
									hierarchy="tertiary"
									data-artifacts-as={typing.as === "page" ? "source" : "page"}
									onClick={() =>
										setTyping({
											at: body.current === null ? 0 : (editorCaret(body.current) ?? 0),
											as: typing.as === "page" ? "source" : "page",
										})
									}
								>
									{typing.as === "page" ? t("asSource") : t("asPage")}
								</Button>
							)
						) : (
							<>
								{dirty ? (
									<span className={styles.version} data-artifacts-unsaved="">
										{t("unsaved")}
									</span>
								) : null}
								<CancelDraft dirty={dirty} onCancel={() => setDraft(null)} />
							</>
						)}
						<Button
							density="compact"
							hierarchy="primary"
							pending={action.pending}
							disabled={!markdown && !dirty}
							data-artifacts-done=""
							onClick={() => void finish()}
						>
							{markdown ? t("done") : movedOn ? t("saveOver", newest) : t("save")}
						</Button>
					</>
				) : (
					<>
						{ask}
						{older !== undefined && write !== undefined ? (
							<Button
								density="compact"
								hierarchy="tertiary"
								pending={action.pending}
								data-artifacts-restore=""
								onClick={() => void restore(older)}
							>
								{t("restore")}
							</Button>
						) : null}
						{older === undefined && writable ? (
							<Button density="compact" hierarchy="tertiary" data-artifacts-edit="" onClick={() => void edit()}>
								{t("edit")}
							</Button>
						) : null}
						{toProject === undefined ? null : (
							<Button
								density="compact"
								hierarchy="tertiary"
								title={t("toProjectHint", toProject.name)}
								pending={action.pending}
								data-artifacts-to-project=""
								onClick={() => void action.run((ctx) => toProject.move(ctx))}
							>
								{t("toProject")}
							</Button>
						)}
						{write === undefined ? null : (
							<Button
								density="compact"
								hierarchy="tertiary"
								aria-expanded={sharing}
								data-artifacts-sharing=""
								onClick={() => setSharing(!sharing)}
							>
								{share.on ? t("sharedNow") : t("share")}
							</Button>
						)}
						<PageMenu
							onRename={rename === "loading" || rename === undefined ? undefined : () => setNaming("again")}
							onDownload={() => void download()}
						/>
					</>
				)}
			</header>
			{sharing && !editing && write !== undefined ? (
				<SharePanel share={share} write={write} newest={newest} versions={versions.map(({ version }) => version)} />
			) : null}
			{editing && movedOn ? (
				<output className={styles.ask} data-artifacts-moved-on="">
					{t("movedOn", newest)}
				</output>
			) : null}
			<div className={styles.body} ref={body}>
				{read === undefined ? null : !markdown ? (
					editing && draft !== null ? (
						<textarea
							className={styles.editor}
							aria-label={t("source")}
							data-artifacts-editor=""
							value={draft.source}
							onChange={(event) => setDraft({ ...draft, source: event.target.value })}
						/>
					) : (
						<PageFrame read={read} version={older ?? newest} title={title} />
					)
				) : older !== undefined ? (
					<OldText key={older} read={read} version={older} />
				) : text.kind === "failed" ? (
					<ErrorLine text={errorText(text.error)} />
				) : text.kind === "open" ? (
					<MarkdownPage
						text={text}
						editing={editing ? typing : undefined}
						onEdit={writable ? type : undefined}
						onTick={writable ? tick : undefined}
						onPlain={() => {
							setPlain(true);
							setTyping((was) => was && { ...was, as: "source" });
						}}
					/>
				) : (
					<div className={styles.paneEmpty}>{t("loading")}</div>
				)}
				<ErrorLine text={action.error} />
			</div>
		</>
	);
}

/** Cancel, out of an HTML page's source: at once with nothing typed, else asked first. */
function CancelDraft({ dirty, onCancel }: { readonly dirty: boolean; readonly onCancel: () => void }) {
	const { t } = useMessages(messages);
	const button = (
		<Button density="compact" hierarchy="tertiary" data-artifacts-cancel="" onClick={dirty ? undefined : onCancel}>
			{t("cancel")}
		</Button>
	);
	if (!dirty) return button;
	return (
		<ConfirmPopover
			trigger={button}
			title={t("discardTitle")}
			text={t("discardText")}
			act={t("discard")}
			onConfirm={async () => onCancel()}
		/>
	);
}

/** What a page's header has less often: Rename, for whoever may, and Download. */
function PageMenu({
	onRename,
	onDownload,
}: {
	readonly onRename: (() => void) | undefined;
	readonly onDownload: () => void;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<IconButton aria-label={t("pageMenu")} density="compact" hierarchy="tertiary" data-artifacts-menu="" />
				}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup>
						{onRename === undefined ? null : (
							<Menu.Item icon={<EditIcon />} data-artifacts-rename="" onClick={onRename}>
								{t("rename")}
							</Menu.Item>
						)}
						<Menu.Item icon={<DownloadIcon />} data-artifacts-download="" onClick={onDownload}>
							{t("download")}
						</Menu.Item>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** One version of a Markdown page as it was kept, rendered. */
export function OldText({ read, version }: { readonly read: PageAccess; readonly version: number }) {
	const { t } = useMessages(messages);
	const action = useAction(read);
	const run = useEffectEvent(action.overlap);
	const [source, setSource] = useState<string>();
	useEffect(() => {
		let current = true;
		void run((ctx) => read.readSource({ version }, ctx)).then((done) => {
			if (current && done.kind === "done") setSource(done.value.source);
		});
		return () => {
			current = false;
		};
	}, [read, version]);
	if (source !== undefined) return <Rendered markdown={source} onEdit={undefined} onTick={undefined} />;
	return action.error === undefined ? (
		<div className={styles.paneEmpty}>{t("loading")}</div>
	) : (
		<ErrorLine text={action.error} />
	);
}

/** One version as the picker names it. */
type Revision = Static<typeof RevisionRow>;

/** When a version was kept, short, in the reader's own way. */
const WHEN = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The page's kept versions, the newest first: read again at each new one. */
function useVersions(read: PageAccess | undefined, newest: number): readonly Revision[] {
	const run = useEffectEvent(useAction(read).overlap);
	const [versions, setVersions] = useState<readonly Revision[]>([]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `newest` moving is what makes the list stale.
	useEffect(() => {
		if (read === undefined) return;
		let current = true;
		void run((ctx) => read.revisions({}, ctx)).then((done) => {
			if (current && done.kind === "done") setVersions(done.value);
		});
		return () => {
			current = false;
		};
	}, [read, newest]);
	return versions;
}
