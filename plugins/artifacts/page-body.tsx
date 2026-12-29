// One page, wherever it shows (the pane beside a chat, its own page): its bar (title, version, Edit, Share, Download) over its
// body. A Markdown page is its live text; an HTML page is its newest revision in a frame, edited as source. Picking an
// older version only shows it; Restore makes it the newest, as a new version.

import { Button } from "@earendil-works/elanor-react";
import type { Static, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type Held,
	useAction,
	useCollabText,
	useErrorText,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import styles from "./artifacts.module.css";
import { editorCaret, sourceShown } from "./caret.ts";
import { type PageId, type PageKind, PageText, type RevisionRow } from "./contract.ts";
import { MarkdownPage, Rendered, type Tick, type Typing } from "./markdown-page.tsx";
import { messages } from "./messages.ts";
import { useToProject } from "./move-to-project.ts";
import { downloadSource, type PageAccess, PageFrame } from "./page-frame.tsx";
import { SharePanel } from "./share-panel.tsx";

/** What a page's hold follows: its format and its newest version. */
export const PAGE_READ = ["now"] as const;

/** A page held as its views need it. */
export type HeldPage = Held<typeof PageKind.contract, typeof PAGE_READ>;

/** An HTML page's source being edited, and the version it was taken from. */
type Draft = { readonly source: string; readonly from: number };

/** Page `page` as `held` from `at`, named `title`; `lead` goes before the title. `shown` is an older version, or none for the newest. */
export function PageBody({
	at,
	page,
	held,
	title,
	lead,
	shown,
	onShow,
}: {
	readonly at: WorkspaceId;
	readonly page: PageId;
	readonly held: HeldPage;
	readonly title: string;
	readonly lead?: ReactNode;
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
	const [draft, setDraft] = useState<Draft>();
	const [sharing, setSharing] = useState(false);
	const older = shown !== undefined && shown !== newest ? shown : undefined;
	const versions = useVersions(read, newest);
	const writable = markdown ? text.kind === "open" && text.writable && write !== undefined : write !== undefined;
	const editing = older === undefined && writable && (markdown ? typing !== undefined : draft !== undefined);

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
		if (done.kind === "done") setDraft({ source: done.value.source, from: done.value.version });
	};
	const finish = async () => {
		if (markdown) {
			// Every edit is the owner's first; one refused for good says why under the editor, and Done stays.
			if (text.kind !== "open") return;
			if ((await action.run(() => text.session.flush())).kind === "done") setTyping(undefined);
			return;
		}
		if (write === undefined || draft === undefined) return;
		const done = await action.run((ctx) =>
			write.writeSource({ source: draft.source, expectedVersion: draft.from }, ctx),
		);
		// Refused (someone saved meanwhile): the words typed stay, with the reason under them.
		if (done.kind === "done") setDraft(undefined);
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
				<h2 className={styles.title}>{title}</h2>
				<span className={styles.spacer} />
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
							<Button
								density="compact"
								hierarchy="tertiary"
								data-artifacts-cancel=""
								onClick={() => setDraft(undefined)}
							>
								{t("cancel")}
							</Button>
						)}
						<Button
							density="compact"
							hierarchy="primary"
							pending={action.pending}
							data-artifacts-done=""
							onClick={() => void finish()}
						>
							{markdown ? t("done") : t("save")}
						</Button>
					</>
				) : (
					<>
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
						<Button
							density="compact"
							hierarchy="tertiary"
							data-artifacts-download=""
							onClick={() => void download()}
						>
							{t("download")}
						</Button>
					</>
				)}
			</header>
			{sharing && !editing && write !== undefined ? (
				<SharePanel share={share} write={write} newest={newest} versions={versions.map(({ version }) => version)} />
			) : null}
			<div className={styles.body} ref={body}>
				{read === undefined ? null : !markdown ? (
					editing && draft !== undefined ? (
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
