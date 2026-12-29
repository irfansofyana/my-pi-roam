// Reject with an optional reason: a press asks why, in the buttons' place, and the next one rejects. The agents are told
// the reason when they ask for the same again.

import { Button, Input } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import { REASON_MAX } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./settings.module.css";

/** The review's buttons: Reject (`label`), then `approve`; pressed, the reason's field with Back and Reject. */
export function RejectOr({
	label,
	disabled,
	reject,
	children,
}: {
	readonly label: string;
	readonly disabled: boolean;
	readonly reject: (reason: string | undefined) => void;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const [reason, setReason] = useState<string | undefined>(undefined);
	if (reason === undefined) {
		return (
			<>
				<Button data-memory-draft-reject="" disabled={disabled} hierarchy="tertiary" onClick={() => setReason("")}>
					{label}
				</Button>
				{children}
			</>
		);
	}
	return (
		<form
			className={styles.reason}
			onSubmit={(event) => {
				event.preventDefault();
				if (!disabled) reject(reason.trim() || undefined);
			}}
		>
			<Input
				aria-label={t("reasonLabel")}
				autoFocus
				data-memory-draft-reason=""
				maxLength={REASON_MAX}
				onValueChange={setReason}
				placeholder={t("reasonLabel")}
				value={reason}
			/>
			<Button disabled={disabled} hierarchy="tertiary" onClick={() => setReason(undefined)} type="button">
				{t("back")}
			</Button>
			<Button data-memory-draft-reject-confirm="" disabled={disabled} type="submit">
				{label}
			</Button>
		</form>
	);
}
