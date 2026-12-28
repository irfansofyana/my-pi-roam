// A revision of an HTML page in its sandboxed frame, from the page route (`frame.ts` says why not inline). Its one-time
// address is asked for each revision shown, and again when the frame loads a second time (its pane moved, which reloads
// an iframe, or the page reloaded itself): an address is good for one load.

import { Button } from "@earendil-works/elanor-react";
import { type Access, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import styles from "./artifacts.module.css";
import type { PageKind } from "./contract.ts";
import { FRAME_SANDBOX, linkAsked, standalone } from "./frame.ts";
import { messages } from "./messages.ts";

/** A page's Read, as its views act on it. */
export type PageAccess = Access<typeof PageKind.contract, "read">;

/** One ask of a revision's address: a new object for each revision shown and each reload. */
type Asked = { readonly read: PageAccess; readonly version: number; readonly reload: number };

/** What an ask was answered. */
type Answer = { readonly asked: Asked; readonly url?: string; readonly error?: string };

/** Revision `version` drawn in its frame: nothing while its address is asked, its words where that was refused. */
export function PageFrame({
	read,
	version,
	title,
}: {
	readonly read: PageAccess;
	readonly version: number;
	readonly title: string;
}): React.JSX.Element {
	const { t } = useMessages(messages);
	const run = useEffectEvent(useAction(read).overlap);
	const [reload, setReload] = useState(0);
	const [answer, setAnswer] = useState<Answer>();
	const asked = useMemo((): Asked => ({ read, version, reload }), [read, version, reload]);
	const loads = useRef<{ url: string | undefined; count: number }>({ url: undefined, count: 0 });
	useEffect(() => {
		let current = true;
		void run((ctx) => asked.read.frame({ version: asked.version }, ctx)).then((done) => {
			if (!current) return;
			if (done.kind === "done") setAnswer({ asked, url: done.value.url });
			else if (done.kind === "failed") setAnswer({ asked, error: done.error });
		});
		return () => {
			current = false;
		};
	}, [asked]);
	// A link pressed in the frame: shown with its whole address first, so a page can't send anything out unseen.
	const frame = useRef<HTMLIFrameElement>(null);
	const [link, setLink] = useState<{ readonly asked: Asked; readonly to: string }>();
	useEffect(() => {
		const heard = (event: MessageEvent) => {
			if (frame.current === null || event.source !== frame.current.contentWindow) return;
			const to = linkAsked(event.data, location.origin);
			if (to !== undefined) setLink({ asked, to });
		};
		window.addEventListener("message", heard);
		return () => window.removeEventListener("message", heard);
	}, [asked]);
	const to = link?.asked === asked ? link.to : undefined;
	// An earlier ask's answer is never drawn as this revision.
	const now = answer?.asked === asked ? answer : undefined;
	if (now?.error !== undefined) return <ErrorLine text={now.error} />;
	const url = now?.url;
	if (url === undefined) return <div className={styles.paneEmpty}>{t("loading")}</div>;
	return (
		<>
			{to === undefined ? null : (
				<div className={styles.ask} role="alert" data-artifacts-link="">
					<span className={styles.askWords}>
						{t("openLink")} <strong>{to}</strong>
					</span>
					<Button density="compact" hierarchy="tertiary" onClick={() => setLink(undefined)}>
						{t("cancel")}
					</Button>
					<a
						className={styles.askOpen}
						href={to}
						target="_blank"
						rel="noopener noreferrer"
						onClick={() => setLink(undefined)}
					>
						{t("open")}
					</a>
				</div>
			)}
			<iframe
				ref={frame}
				key={url}
				className={styles.frame}
				title={title}
				sandbox={FRAME_SANDBOX}
				referrerPolicy="no-referrer"
				src={url}
				data-artifacts-frame=""
				onLoad={() => {
					if (loads.current.url !== url) loads.current = { url, count: 0 };
					loads.current.count += 1;
					if (loads.current.count > 1) setReload((at) => at + 1);
				}}
			/>
		</>
	);
}

/** Downloads a page as one file named after it: HTML whole with its policy, Markdown as it is written. */
export function downloadSource(name: string, source: string, format: "markdown" | "html"): void {
	const base =
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 60) || "page";
	const [text, type, ending] =
		format === "html" ? [standalone(source), "text/html", "html"] : [source, "text/markdown", "md"];
	const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
	const link = document.createElement("a");
	link.href = url;
	link.download = `${base}.${ending}`;
	link.click();
	URL.revokeObjectURL(url);
}
