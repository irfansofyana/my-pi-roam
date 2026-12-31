// The branch a card starts from and lands on, when that is not the board's: a field to type in, which offers the
// repository's branches. They are only offered: a name typed ahead of its branch is fine, and starting the card says when
// there is none.

import { type Access, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useId, useState } from "react";
import styles from "./board.module.css";
import type { BoardKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The field: empty is the board's own base branch. */
export function BaseField({
	value,
	onChange,
	disabled,
	write,
}: {
	readonly value: string;
	readonly onChange: (base: string) => void;
	readonly disabled: boolean;
	readonly write: Access<typeof BoardKind.contract, "write">;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const id = useId();
	const [branches, setBranches] = useState<readonly string[]>([]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: read once, as the form opens.
	useEffect(() => {
		let shown = true;
		void action
			.overlap((ctx) => write.branches({}, ctx))
			.then((done) => {
				if (shown && done.kind === "done") setBranches(done.value);
			});
		return () => {
			shown = false;
		};
	}, []);
	return (
		<label className={styles.field}>
			<span>{t("startFrom")}</span>
			<input
				aria-describedby={`${id}-hint`}
				autoCapitalize="off"
				autoComplete="off"
				data-kanban-base=""
				disabled={disabled}
				list={`${id}-branches`}
				maxLength={200}
				onChange={(event) => onChange(event.target.value)}
				placeholder={t("startFromBoard")}
				spellCheck={false}
				type="text"
				value={value}
			/>
			<datalist id={`${id}-branches`}>
				{branches.map((branch) => (
					<option key={branch} value={branch} />
				))}
			</datalist>
			<span className={styles.hint} id={`${id}-hint`}>
				{t("startFromHint")}
			</span>
		</label>
	);
}
