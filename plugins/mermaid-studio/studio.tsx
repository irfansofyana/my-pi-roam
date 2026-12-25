// The studio: a diagram's live Mermaid code and the diagram the page's engine draws, one of three modes (the diagram,
// the code editor, or both), a toolbar to copy, download, zoom and go fullscreen, and templates to start from. Used by
// the diagram kind's view and by its side pane beside a session's chat.

import { Button, Text } from "@earendil-works/elanor-react";
import type { CollabText } from "@earendil-works/pi-roam/v1/web";
import {
	type Access,
	ErrorLine,
	TextEditor,
	useAction,
	useCollabText,
	useErrorText,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import { type DiagramKind, DiagramText } from "./contract.ts";
import { type Drawn, MermaidDiagram } from "./mermaid-diagram.tsx";
import { messages } from "./messages.ts";
import { TEMPLATES, type Template } from "./templates.ts";

/** A diagram's Read and Write, as the studio acts on them. */
type Read = Access<typeof DiagramKind.contract, "read">;
type Write = Access<typeof DiagramKind.contract, "write">;

/** An open shared text (`useCollabText`'s answer once it is). */
type OpenText = Extract<CollabText, { readonly kind: "open" }>;

/** What the studio shows: the diagram, the code, or both. */
type Mode = "diagram" | "split" | "code";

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

/** The studio for an open text. */
function OpenStudio({ text, write, title }: { text: OpenText; write: Write | undefined; title?: string }) {
	const { t } = useMessages(messages);
	const code = useTextString(text.session);
	const narrow = useNarrowViewport();
	const [mode, setMode] = useState<Mode>("diagram");
	const [zoom, setZoom] = useState(1);
	const [expanded, setExpanded] = useState(false);
	const [flash, setFlash] = useState<string | undefined>(undefined);
	const [downloads, setDownloads] = useState(false);
	const [templates, setTemplates] = useState(false);
	const [pending, setPending] = useState<Template | undefined>(undefined);
	const [drawn, setDrawn] = useState<Drawn>({ svg: undefined, state: undefined });
	const action = useAction(write);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const onDrawn = useCallback((next: Drawn) => {
		setDrawn((now) => (now.svg === next.svg && now.state === next.state ? now : next));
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
	const downloadSvg = () => {
		if (drawn.svg !== undefined) download(new Blob([drawn.svg], { type: "image/svg+xml" }), `${base}.svg`);
	};
	const downloadPng = async () => {
		if (drawn.svg === undefined) return;
		try {
			download(await svgToPng(drawn.svg), `${base}.png`);
		} catch {
			note(t("copyFailed"));
		}
	};
	const downloadMmd = () => download(new Blob([code], { type: "text/plain" }), `${base}.mmd`);
	const apply = (template: Template) => {
		if (write === undefined) return;
		void action.run((ctx) => write.writeText({ code: template.code }, ctx));
		setPending(undefined);
		setTemplates(false);
	};
	const showCode = mode === "code" || mode === "split";
	const showDiagram = mode === "diagram" || mode === "split";
	const canWrite = write !== undefined;
	return (
		<div
			data-mermaid-studio=""
			data-mermaid-mode={mode}
			style={{
				display: "flex",
				flexDirection: "column",
				gap: 8,
				height: "100%",
				minHeight: 0,
				padding: 8,
				boxSizing: "border-box",
				...(expanded
					? { position: "fixed", inset: 0, zIndex: 1000, background: "Canvas", color: "CanvasText" }
					: {}),
			}}
		>
			<div data-mermaid-toolbar="" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
				{(["diagram", "split", "code"] as const).map((each) => (
					<Button
						key={each}
						density="compact"
						hierarchy={mode === each ? "primary" : "tertiary"}
						data-mermaid-mode-button={each}
						onClick={() => setMode(each)}
					>
						{t(each === "diagram" ? "modeDiagram" : each === "split" ? "modeSplit" : "modeCode")}
					</Button>
				))}
				{showDiagram ? (
					<>
						<Button
							density="compact"
							hierarchy="tertiary"
							onClick={() => setZoom((now) => Math.max(0.25, now - 0.25))}
						>
							{t("zoomOut")}
						</Button>
						<Button
							density="compact"
							hierarchy="tertiary"
							onClick={() => setZoom((now) => Math.min(4, now + 0.25))}
						>
							{t("zoomIn")}
						</Button>
						<Button density="compact" hierarchy="tertiary" onClick={() => setZoom(1)}>
							{t("zoomReset")}
						</Button>
					</>
				) : null}
				<Button
					density="compact"
					hierarchy="tertiary"
					disabled={drawn.svg === undefined}
					data-mermaid-copy={""}
					onClick={() => drawn.svg !== undefined && void copy(drawn.svg)}
				>
					{t("copyDiagram")}
				</Button>
				<Button density="compact" hierarchy="tertiary" data-mermaid-copy-code={""} onClick={() => void copy(code)}>
					{t("copyCode")}
				</Button>
				<Button density="compact" hierarchy="tertiary" onClick={() => setDownloads((now) => !now)}>
					{t("download")}
				</Button>
				{canWrite ? (
					<Button density="compact" hierarchy="tertiary" onClick={() => setTemplates((now) => !now)}>
						{templates ? t("hideTemplates") : t("templates")}
					</Button>
				) : null}
				<Button density="compact" hierarchy="tertiary" onClick={() => setExpanded((now) => !now)}>
					{expanded ? t("exitFullscreen") : t("fullscreen")}
				</Button>
				{flash === undefined ? null : <Text data-mermaid-flash="">{flash}</Text>}
			</div>
			{downloads ? (
				<div data-mermaid-downloads="" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
					<Button density="compact" hierarchy="tertiary" disabled={drawn.svg === undefined} onClick={downloadSvg}>
						{t("downloadSvg")}
					</Button>
					<Button
						density="compact"
						hierarchy="tertiary"
						disabled={drawn.svg === undefined}
						onClick={() => void downloadPng()}
					>
						{t("downloadPng")}
					</Button>
					<Button density="compact" hierarchy="tertiary" onClick={downloadMmd}>
						{t("downloadMmd")}
					</Button>
				</div>
			) : null}
			{canWrite && (templates || code.trim() === "") ? (
				<div data-mermaid-templates="" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
					{TEMPLATES.map((template) => (
						<Button
							key={template.title}
							density="compact"
							hierarchy="tertiary"
							pending={action.pending}
							onClick={() => {
								if (code.trim() === "") apply(template);
								else setPending(template);
							}}
						>
							{template.title}
						</Button>
					))}
				</div>
			) : null}
			{pending !== undefined ? (
				<div data-mermaid-confirm="" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
					<Text>{t("replaceTemplate", pending.title)}</Text>
					<Button density="compact" data-mermaid-replace="" onClick={() => apply(pending)}>
						{t("replace")}
					</Button>
					<Button density="compact" hierarchy="tertiary" onClick={() => setPending(undefined)}>
						{t("cancel")}
					</Button>
				</div>
			) : null}
			<ErrorLine text={action.error} />
			<div
				style={{
					display: "flex",
					flexDirection: narrow ? "column" : "row",
					gap: 8,
					flex: 1,
					minHeight: 0,
				}}
			>
				{showDiagram ? (
					<div
						data-mermaid-pane="diagram"
						style={{
							flex: 1,
							minHeight: 160,
							overflow: "auto",
							border: "1px solid var(--color-border, #d0d0d0)",
							borderRadius: 6,
							padding: 8,
						}}
					>
						{code.trim() === "" ? (
							<Text>{t("empty")}</Text>
						) : (
							<div
								data-mermaid-canvas=""
								style={{
									transform: `scale(${zoom})`,
									transformOrigin: "top left",
									width: `${100 / zoom}%`,
								}}
							>
								<MermaidDiagram source={code} label={t("diagramLabel")} onDrawn={onDrawn} />
							</div>
						)}
						{drawn.state === "source" ? <Text data-mermaid-error="">{t("diagramError")}</Text> : null}
					</div>
				) : null}
				{showCode ? (
					<div
						data-mermaid-pane="code"
						style={{
							flex: 1,
							minHeight: 200,
							display: "flex",
							flexDirection: "column",
							border: "1px solid var(--color-border, #d0d0d0)",
							borderRadius: 6,
							overflow: "hidden",
						}}
					>
						<div data-mermaid-editor="" style={{ flex: 1, minHeight: 0 }}>
							<TextEditor label={t("editorLabel")} language="plain" text={text} />
						</div>
						{write === undefined ? <Text>{t("readOnly")}</Text> : null}
					</div>
				) : null}
			</div>
		</div>
	);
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

/** Draws the SVG `svg` to a PNG blob at twice its size. */
function svgToPng(svg: string): Promise<Blob> {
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
