// A page's sharing, under its bar: off, one press shares it; on, its link with Copy, what the link shows (the newest
// version always, or one that stays), and Stop sharing. The link is the Pi's own address and opens for its owners alone.

import { Button } from "@earendil-works/elanor-react";
import {
	type Access,
	ErrorLine,
	useAction,
	useLinkHref,
	useMessages,
	usePublicHref,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./artifacts.module.css";
import { type PageKind, type ShareState, sharedPath } from "./contract.ts";
import { messages } from "./messages.ts";

/** The share panel of the page `write` changes, whose newest version is `newest`; `versions` are the ones a link may stay at. */
export function SharePanel({
	share,
	write,
	newest,
	versions,
}: {
	readonly share: ShareState;
	readonly write: Access<typeof PageKind.contract, "write">;
	readonly newest: number;
	readonly versions: readonly number[];
}) {
	const { t } = useMessages(messages);
	const action = useAction(write);
	const copying = useAction();
	const linkHref = useLinkHref();
	const publicHref = usePublicHref();
	const [copied, setCopied] = useState<string>();
	const publish = (pin: string) => void action.run((ctx) => write.publish({ pin }, ctx));
	if (!share.on || share.slug === undefined)
		return (
			<div className={styles.ask} data-artifacts-share="off">
				<span className={styles.askWords}>{t("shareHint")}</span>
				<Button
					density="compact"
					hierarchy="primary"
					pending={action.pending}
					data-artifacts-publish=""
					onClick={() => publish(LATEST)}
				>
					{t("shareOn")}
				</Button>
				<ErrorLine text={action.error} />
			</div>
		);
	// None until the Pi's own address is known: a link must not name one that only this browser reaches.
	const link = publicHref?.(linkHref(sharedPath(share.slug)));
	const pin = share.pin ?? LATEST;
	const pinnable = [...new Set([...(pin === LATEST ? [] : [Number(pin)]), newest, ...versions])].sort((a, b) => b - a);
	return (
		<div className={styles.share} data-artifacts-share="on">
			<div className={styles.shareLine}>
				<input
					className={styles.shareLink}
					readOnly
					aria-label={t("shareLink")}
					value={link ?? ""}
					onFocus={(event) => event.target.select()}
					data-artifacts-share-link=""
				/>
				{/* A page not served over HTTPS has no clipboard: its link is selected by a press on it instead. */}
				{link === undefined || navigator.clipboard === undefined ? null : (
					<Button
						density="compact"
						hierarchy="primary"
						pending={copying.pending}
						data-artifacts-share-copy=""
						onClick={async () => {
							const done = await copying.run(() => navigator.clipboard.writeText(link));
							if (done.kind === "done") setCopied(link);
						}}
					>
						{copied === link ? t("copied") : t("copyLink")}
					</Button>
				)}
			</div>
			<div className={styles.shareLine}>
				<label className={styles.newIn}>
					{t("shows")}
					<select
						className={styles.placeFilter}
						value={pin}
						disabled={action.pending}
						onChange={(event) => publish(event.target.value)}
						data-artifacts-share-pin=""
					>
						<option value={LATEST}>{t("showsNewest")}</option>
						{pinnable.map((version) => (
							<option key={version} value={String(version)}>
								{t("showsOnly", version)}
							</option>
						))}
					</select>
				</label>
				<span className={styles.spacer} />
				<Button
					density="compact"
					hierarchy="tertiary"
					pending={action.pending}
					data-artifacts-unpublish=""
					onClick={() => void action.run((ctx) => write.unpublish({}, ctx))}
				>
					{t("shareOff")}
				</Button>
			</div>
			<div className={styles.paneHint}>{t("sharedHint")}</div>
			<ErrorLine text={action.error ?? copying.error} />
		</div>
	);
}

/** The pin of a link that always shows the newest version. */
const LATEST = "latest";
