// The repro's clearer status marks: replaces the sessions plugin's `SessionMark` token from this plugin's web facet
// (`web.tsx`), so a session row's end reads at a glance: a 16px accent ring while working, an 8px accent dot unread, an
// ErrorIcon failed (its reason in the name and tooltip), and the same empty 16px slot idle.

import { ErrorIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { SessionMarkProps } from "@earendil-works/pi-roam/v1/web/sessions";
import { messages } from "./messages.ts";
import styles from "./threads.module.css";

/** A session's status mark over `SessionMarkProps`, drawing this plugin's clearer shapes. */
export function ThreadsSessionMark({ status, reason }: SessionMarkProps) {
	const { t } = useMessages(messages);
	switch (status) {
		case "idle":
			return <span aria-hidden className={styles.markSlot} data-session-mark={status} />;
		case "working":
			return (
				<span aria-label={t("markWorking")} className={styles.markSlot} data-session-mark={status} role="img">
					<span className={styles.markRing} data-threads-mark-ring="" />
				</span>
			);
		case "unread":
			return (
				<span aria-label={t("markUnread")} className={styles.markSlot} data-session-mark={status} role="img">
					<span className={styles.markDot} data-threads-mark-dot="" />
				</span>
			);
		case "failed":
			return (
				<span
					aria-label={reason === undefined ? t("markFailed") : t("markFailedWhy", reason)}
					className={styles.markSlot}
					data-session-mark={status}
					role="img"
					title={reason}
				>
					<span className={styles.markError} data-threads-mark-error="">
						<ErrorIcon />
					</span>
				</span>
			);
	}
}
