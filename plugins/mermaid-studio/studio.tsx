// The studio: a Mermaid editor and its preview beside each other (Mermaid Live Editor's two panes), with a top bar
// holding the mode switch (Diagram / Split / Code), templates and download, a zoomable dotted preview canvas and the
// page's own collaborative code editor. Used by the diagram kind's view and by its side pane beside a session's chat.

import { Button, IconButton, SegmentedControl } from "@earendil-works/elanor-react";
import type { CollabText } from "@earendil-works/pi-roam/v1/web";
import {
	type Access,
	CheckIcon,
	CodeIcon,
	CompressIcon,
	DownloadIcon,
	DrawIcon,
	ErrorLine,
	Menu,
	OpenInFullIcon,
	TextEditor,
	useAction,
	useCollabText,
	useErrorText,
	useMessages,
	useNarrowViewport,
	usePopup,
	ViewColumn2Icon,
	VisibilityIcon,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, useCallback, useEffect, useRef, useState } from "react";
import { type DiagramKind, DiagramText } from "./contract.ts";
import styles from "./mermaid.module.css";
import { type Drawn, MermaidDiagram } from "./mermaid-diagram.tsx";
import { messages } from "./messages.ts";
import { TEMPLATES, type Template } from "./templates.ts";
import { useZoom } from "./zoom.ts";

/** A diagram's Read and Write, as the studio acts on them. */
type Read = Access<typeof DiagramKind.contract, "read">;
type Write = Access<typeof DiagramKind.contract, "write">;

/** An open shared text (`useCollabText`'s answer once it is). */
type OpenText = Extract<CollabText, { readonly kind: "open" }>;

/** What the studio shows: the diagram, the code, or both. */
type Mode = "diagram" | "split" | "code";

/** The diagram's own theme: the page's (`auto`), or always light or dark, whatever Pi Roam's appearance is. */
type Theme = "auto" | "light" | "dark";

/** Where the diagram's theme is kept: per browser, not in the diagram. */
const THEME_KEY = "mermaid-studio.theme";

/** The mode switch's choices, in order. */
const MODES: readonly {
	readonly mode: Mode;
	readonly label: "modeDiagram" | "modeSplit" | "modeCode";
	readonly Icon: ComponentType;
}[] = [
	{ mode: "diagram", label: "modeDiagram", Icon: VisibilityIcon },
	{ mode: "split", label: "modeSplit", Icon: ViewColumn2Icon },
	{ mode: "code", label: "modeCode", Icon: CodeIcon },
];

/** The studio over `read` and `write`: nothing for a reader without Read. */
export function Studio({
	read,
	write,
	title,
}: {
	readonly read: Read | undefined;
	readonly write: Write | undefined;
	readonly title?: string;
}) {
	const text = useCollabText(DiagramText, read, write);
	const errorText = useErrorText();
	if (read === undefined) return null;
	switch (text.kind) {
		case "none":
		case "loading":
			return null;
		case "failed":
			return <ErrorLine text={errorText(text.error)} />;
		case "open":
			return <OpenStudio text={text} write={write} title={title} />;
	}
}

/** The code a session shows at one change: each change renders the caller once. */
function useTextString(session: OpenText["session"]): string {
	const [shown, setShown] = useState<{ readonly session: OpenText["session"]; readonly code: string }>(() => ({
		session,
		code: session.text.toString(),
	}));
	useEffect(() => {
		const update = () => setShown({ session, code: session.text.toString() });
		update();
		return session.follow(update);
	}, [session]);
	return shown.session === session ? shown.code : session.text.toString();
}

/** The diagram theme, kept in this browser. */
function useDiagramTheme(): readonly [Theme, (value: Theme) => void] {
	const [theme, setTheme] = useState<Theme>(() => {
		try {
			const saved = localStorage.getItem(THEME_KEY);
			return saved === "light" || saved === "dark" || saved === "auto" ? saved : "auto";
		} catch {
			return "auto";
		}
	});
	const set = useCallback((value: Theme) => {
		setTheme(value);
		try {
			localStorage.setItem(THEME_KEY, value);
		} catch {
			// The page may keep no storage: the theme holds for this view then.
		}
	}, []);
	return [theme, set] as const;
}

/** The studio for an open text. */
function OpenStudio({ text, write, title }: { text: OpenText; write: Write | undefined; title?: string }) {
	const { t } = useMessages(messages);
	const code = useTextString(text.session);
	const narrow = useNarrowViewport();
	const [theme, setTheme] = useDiagramTheme();
	const [mode, setMode] = useState<Mode>(() => (narrow ? "diagram" : "split"));
	const [expanded, setExpanded] = useState(false);
	const [flash, setFlash] = useState<string | undefined>(undefined);
	const [pending, setPending] = useState<Template | undefined>(undefined);
	const [drawn, setDrawn] = useState<Drawn>({ svg: undefined, state: undefined, palette: undefined });
	const view = useZoom(drawn.svg);
	const templatesPopup = usePopup();
	const downloadPopup = usePopup();
	const themePopup = usePopup();
	const action = useAction(write);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const onDrawn = useCallback((next: Drawn) => {
		setDrawn((now) =>
			now.svg === next.svg && now.state === next.state && now.palette === next.palette ? now : next,
		);
	}, []);
	useEffect(
		() => () => {
			if (timer.current !== undefined) clearTimeout(timer.current);
		},
		[],
	);
	useEffect(() => {
		if (!expanded) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") setExpanded(false);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [expanded]);

	const note = (what: string) => {
		setFlash(what);
		if (timer.current !== undefined) clearTimeout(timer.current);
		timer.current = setTimeout(() => setFlash(undefined), 1600);
	};
	const copy = async (value: string) => {
		try {
			await navigator.clipboard.writeText(value);
			note(t("copied"));
		} catch {
			note(t("copyFailed"));
		}
	};
	const base = slug(title ?? "mermaid-diagram");
	// The drawn SVG with the theme's Pele variables on its root: what is copied or saved keeps the theme it shows.
	const exportSvg = (): string | undefined =>
		drawn.svg === undefined ? undefined : withPalette(drawn.svg, drawn.palette);
	const downloadSvg = () => {
		const svg = exportSvg();
		if (svg !== undefined) download(new Blob([svg], { type: "image/svg+xml" }), `${base}.svg`);
	};
	const downloadPng = async () => {
		const svg = exportSvg();
		if (svg === undefined) return;
		try {
			download(await svgToPng(svg, drawn.palette), `${base}.png`);
		} catch {
			note(t("copyFailed"));
		}
	};
	const downloadMmd = () => download(new Blob([code], { type: "text/plain" }), `${base}.mmd`);
	const apply = (template: Template) => {
		if (write === undefined) return;
		void action.run((ctx) => write.writeText({ code: template.code }, ctx));
		setPending(undefined);
	};
	const pickTemplate = (template: Template) => {
		if (code.trim() === "") apply(template);
		else setPending(template);
	};
	const showCode = mode === "code" || mode === "split";
	const showDiagram = mode === "diagram" || mode === "split";
	const canWrite = write !== undefined;
	const empty = code.trim() === "";
	const lineCount = code === "" ? 0 : code.split("\n").length;
	const themeName = t(theme === "auto" ? "themeAuto" : theme === "light" ? "themeLight" : "themeDark");
	const themeClass = theme === "light" ? styles.themeLight : theme === "dark" ? styles.themeDark : undefined;
	return (
		<div
			className={`${styles.studio}${themeClass === undefined ? "" : ` ${themeClass}`}${expanded ? ` ${styles.expanded}` : ""}`}
			data-mermaid-studio=""
			data-mermaid-mode={mode}
			data-mermaid-theme={theme}
		>
			<div className={styles.bar} data-mermaid-toolbar="">
				<div className={styles.brand}>
					<span className={styles.mark}>
						<DrawIcon />
					</span>
					<span className={styles.title}>{t("studioTitle")}</span>
				</div>
				<div className={styles.spacer} />
				<SegmentedControl.Root
					aria-label={t("studioTitle")}
					density="compact"
					value={[mode]}
					onValueChange={(next) => {
						const chosen = next[0];
						if (chosen === "diagram" || chosen === "split" || chosen === "code") setMode(chosen);
					}}
				>
					{MODES.map(({ mode: each, label, Icon }) => (
						<SegmentedControl.Item data-mermaid-mode-button={each} key={each} value={each}>
							<span className={styles.segmentContent}>
								<Icon />
								<span>{t(label)}</span>
							</span>
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
				<div className={styles.spacer} />
				{flash === undefined ? null : (
					<span className={styles.flash} data-mermaid-flash="">
						{flash}
					</span>
				)}
				<Menu.Root popup={themePopup}>
					<Menu.Trigger render={<Button density="compact" hierarchy="tertiary" data-mermaid-theme-button="" />}>
						{`${t("theme")}: ${themeName}`}
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup>
								{(["auto", "light", "dark"] as const).map((value) => (
									<Menu.Item
										key={value}
										icon={theme === value ? <CheckIcon /> : undefined}
										data-mermaid-theme-option={value}
										onClick={() => setTheme(value)}
									>
										{t(value === "auto" ? "themeAuto" : value === "light" ? "themeLight" : "themeDark")}
									</Menu.Item>
								))}
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
				<Menu.Root popup={templatesPopup}>
					<Menu.Trigger
						render={
							<Button
								density="compact"
								hierarchy="tertiary"
								iconStart={<DrawIcon />}
								disabled={!canWrite}
								data-mermaid-templates-button=""
							/>
						}
					>
						{t("templates")}
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup>
								{TEMPLATES.map((template) => (
									<Menu.Item key={template.title} onClick={() => pickTemplate(template)}>
										{template.title}
									</Menu.Item>
								))}
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
				<Menu.Root popup={downloadPopup}>
					<Menu.Trigger
						render={
							<Button
								density="compact"
								hierarchy="tertiary"
								iconStart={<DownloadIcon />}
								data-mermaid-download-button=""
							/>
						}
					>
						{t("download")}
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup>
								<Menu.Item data-mermaid-download="svg" onClick={() => drawn.svg !== undefined && downloadSvg()}>
									{t("downloadSvg")}
								</Menu.Item>
								<Menu.Item data-mermaid-download="png" onClick={() => void downloadPng()}>
									{t("downloadPng")}
								</Menu.Item>
								<Menu.Item data-mermaid-download="mmd" onClick={downloadMmd}>
									{t("downloadMmd")}
								</Menu.Item>
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
				<IconButton
					aria-label={expanded ? t("exitFullscreen") : t("fullscreen")}
					density="compact"
					hierarchy="tertiary"
					data-mermaid-fullscreen=""
					onClick={() => setExpanded((now) => !now)}
				>
					{expanded ? <CompressIcon /> : <OpenInFullIcon />}
				</IconButton>
			</div>
			{pending !== undefined ? (
				<div className={styles.banner} data-mermaid-confirm="">
					<span>{t("replaceTemplate", pending.title)}</span>
					<span className={styles.spacer} />
					<Button density="compact" hierarchy="tertiary" onClick={() => setPending(undefined)}>
						{t("cancel")}
					</Button>
					<Button density="compact" data-mermaid-replace="" onClick={() => apply(pending)}>
						{t("replace")}
					</Button>
				</div>
			) : null}
			{action.error === undefined ? null : (
				<div className={styles.banner}>
					<ErrorLine text={action.error} />
				</div>
			)}
			<div className={styles.workspace}>
				{showCode ? (
					<section className={styles.panel} data-mermaid-pane="code">
						<div className={styles.panelBar}>
							<CodeIcon />
							<span className={styles.panelTitle}>{t("codeLabel")}</span>
							{canWrite ? null : <span className={styles.meta}>{t("readOnly")}</span>}
							<span className={styles.spacer} />
							<span className={styles.meta} data-mermaid-lines="">
								{t("lines", lineCount)}
							</span>
							<Button
								density="compact"
								hierarchy="tertiary"
								data-mermaid-copy-code=""
								onClick={() => void copy(code)}
							>
								{t("copyCode")}
							</Button>
						</div>
						<div className={styles.editor} data-mermaid-editor="">
							<TextEditor label={t("editorLabel")} language="plain" text={text} />
						</div>
					</section>
				) : null}
				{showDiagram ? (
					<section className={styles.panel} data-mermaid-pane="diagram">
						<div className={styles.panelBar}>
							<VisibilityIcon />
							<span className={styles.panelTitle}>{t("previewLabel")}</span>
							<span className={styles.spacer} />
							<Button
								density="compact"
								hierarchy="tertiary"
								aria-label={t("zoomOut")}
								data-mermaid-zoom-out=""
								onClick={view.zoomOut}
							>
								−
							</Button>
							<button
								className={styles.zoom}
								data-mermaid-zoom=""
								onClick={view.reset}
								title={t("zoomReset")}
								type="button"
							>
								{Math.round(view.zoom * 100)}%
							</button>
							<Button
								density="compact"
								hierarchy="tertiary"
								aria-label={t("zoomIn")}
								data-mermaid-zoom-in=""
								onClick={view.zoomIn}
							>
								+
							</Button>
							<Button density="compact" hierarchy="tertiary" data-mermaid-zoom-fit="" onClick={view.fit}>
								{t("zoomFit")}
							</Button>
							<span className={styles.divider} />
							<Button
								density="compact"
								hierarchy="tertiary"
								disabled={drawn.svg === undefined}
								data-mermaid-copy=""
								onClick={() => {
									const svg = exportSvg();
									if (svg !== undefined) void copy(svg);
								}}
							>
								{t("copyDiagram")}
							</Button>
						</div>
						<section
							{...view.canvas}
							aria-label={t("canvasLabel")}
							className={styles.canvas}
							data-mermaid-canvas=""
							// biome-ignore lint/a11y/noNoninteractiveTabindex: scrolled and zoomed by keyboard.
							tabIndex={0}
						>
							{empty ? (
								canWrite ? (
									<div className={styles.empty} data-mermaid-empty="">
										<div className={styles.emptyMark}>
											<DrawIcon />
										</div>
										<div className={styles.emptyTitle}>{t("startTitle")}</div>
										<div className={styles.emptyHint}>{t("startHint")}</div>
										<div className={styles.templates}>
											{TEMPLATES.map((template) => (
												<button
													key={template.title}
													type="button"
													className={styles.templateCard}
													data-mermaid-template={template.title}
													onClick={() => apply(template)}
												>
													<span className={styles.templateCardTitle}>{template.title}</span>
													<span className={styles.templateCardHint}>{template.hint}</span>
												</button>
											))}
										</div>
									</div>
								) : (
									<div className={styles.emptyHint}>{t("empty")}</div>
								)
							) : (
								<div {...view.box} className={styles.drawing} data-mermaid-drawing="">
									<div {...view.stage} className={styles.stage} data-mermaid-stage="">
										<MermaidDiagram source={code} label={t("diagramLabel")} onDrawn={onDrawn} />
									</div>
								</div>
							)}
							{drawn.state === "source" && !empty ? (
								<div className={styles.errorNote} data-mermaid-error="">
									<WarningIcon />
									<span>{t("diagramError")}</span>
								</div>
							) : null}
						</section>
					</section>
				) : null}
			</div>
		</div>
	);
}

/** `svg` with `palette`'s Pele variables added to its root's style, so the file keeps the theme it was drawn in. */
function withPalette(svg: string, palette: string | undefined): string {
	if (palette === undefined) return svg;
	const open = /^<svg\b[^>]*>/.exec(svg);
	if (open === null) return svg;
	const tag = open[0];
	const style = /\sstyle="([^"]*)"/.exec(tag);
	const next =
		style === null
			? tag.replace(/^<svg\b/, `<svg style="${palette}"`)
			: tag.replace(style[0], ` style="${style[1]};${palette}"`);
	return next + svg.slice(tag.length);
}

/** A file name from a title. */
function slug(name: string): string {
	return (
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-|-$/g, "") || "diagram"
	);
}

/** Hands `blob` to the browser as a download named `name`. */
function download(blob: Blob, name: string): void {
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	document.body.append(link);
	link.click();
	link.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Draws the SVG `svg` to a PNG blob at twice its size, over `palette`'s background. */
function svgToPng(svg: string, palette: string | undefined): Promise<Blob> {
	const box = /viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(svg);
	const width = Number(box?.[1] ?? 800) || 800;
	const height = Number(box?.[2] ?? 600) || 600;
	const scale = 2;
	return new Promise<Blob>((resolve, reject) => {
		const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
		const image = new Image();
		image.onload = () => {
			try {
				const canvas = document.createElement("canvas");
				canvas.width = Math.ceil(width * scale);
				canvas.height = Math.ceil(height * scale);
				const ctx = canvas.getContext("2d");
				if (ctx === null) throw new Error("no canvas");
				const background = palette === undefined ? undefined : /--pele-bg\s*:\s*([^;]+)/.exec(palette)?.[1]?.trim();
				if (background !== undefined && background !== "") {
					ctx.fillStyle = background;
					ctx.fillRect(0, 0, canvas.width, canvas.height);
				}
				ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
				canvas.toBlob((blob) => {
					URL.revokeObjectURL(url);
					if (blob === null) reject(new Error("no PNG"));
					else resolve(blob);
				}, "image/png");
			} catch (error) {
				URL.revokeObjectURL(url);
				reject(error);
			}
		};
		image.onerror = () => {
			URL.revokeObjectURL(url);
			reject(new Error("the drawing could not be read"));
		};
		image.src = url;
	});
}
