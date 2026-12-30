// A page's name in its header: pressed to rename it in place, by whoever may rename things where the page lives. A page
// just made opens with its name selected here, and its text follows once the name is settled.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useLocate, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import styles from "./artifacts.module.css";
import type { PageId } from "./contract.ts";
import { messages } from "./messages.ts";

const NO_READ = [] as const;

/** The rename the reader may do in the page's own place: `loading` until known, `undefined` where they may not. */
export function useRename(at: WorkspaceId, page: PageId) {
	const located = useLocate({ kind: "thing", workspace: at, thing: page });
	const row =
		located.kind === "ready" &&
		(located.placement === "here" || located.placement === "above" || located.placement === "hidden")
			? located.row
			: undefined;
	const home = useWorkspace(row === undefined ? undefined : (row.from ?? at), NO_READ);
	if (located.kind === "loading" || (row !== undefined && home.kind === "loading")) return "loading";
	return row !== undefined && home.kind === "ready" ? home.held.can.rename : undefined;
}

/** What `useRename` answers. */
export type Rename = ReturnType<typeof useRename>;

/** How naming ended: by a key in the field, or by going elsewhere on the page. */
export type NamedBy = "key" | "leaving";

/** The page's name; `naming` shows its field, `hidden` leaves the name itself out (the window's bar has it). */
export function PageTitle({
	page,
	title,
	rename,
	naming,
	hidden,
	onName,
	onNamed,
}: {
	readonly page: PageId;
	readonly title: string;
	readonly rename: Rename;
	readonly naming: boolean;
	readonly hidden: boolean;
	readonly onName: () => void;
	readonly onNamed: (by: NamedBy) => void;
}) {
	const { t } = useMessages(messages);
	const may = rename !== "loading" && rename !== undefined ? rename : undefined;
	if (naming && may !== undefined) return <NameField page={page} title={title} rename={may} onNamed={onNamed} />;
	if (hidden) return <span className={styles.spacer} />;
	return (
		<h2 className={styles.title}>
			{may === undefined ? (
				title
			) : (
				<button
					type="button"
					className={styles.titleButton}
					title={t("rename")}
					data-artifacts-title=""
					onClick={onName}
				>
					{title}
				</button>
			)}
		</h2>
	);
}

/** The name being typed: Enter or going elsewhere saves it, Escape leaves it as it was. */
function NameField({
	page,
	title,
	rename,
	onNamed,
}: {
	readonly page: PageId;
	readonly title: string;
	readonly rename: Exclude<Rename, "loading" | undefined>;
	readonly onNamed: (by: NamedBy) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(rename);
	const [name, setName] = useState(title);
	const field = useRef<HTMLInputElement>(null);
	// Enter ends the field, whose going then reads as leaving it: one end alone counts.
	const ending = useRef(false);
	useEffect(() => {
		field.current?.focus();
		field.current?.select();
	}, []);
	const save = async (by: NamedBy) => {
		if (ending.current) return;
		ending.current = true;
		const next = name.trim();
		if (next !== "" && next !== title) {
			const done = await action.run((ctx) => rename.renameThing({ thing: page, name: next }, ctx));
			if (done.kind !== "done") {
				ending.current = false;
				return;
			}
		}
		onNamed(by);
	};
	return (
		<form
			className={styles.titleForm}
			onSubmit={(event) => {
				event.preventDefault();
				void save("key");
			}}
		>
			<input
				ref={field}
				className={styles.titleField}
				aria-label={t("pageName")}
				value={name}
				data-artifacts-name=""
				onChange={(event) => setName(event.target.value)}
				onBlur={() => void save("leaving")}
				onKeyDown={(event) => {
					if (event.key !== "Escape") return;
					event.preventDefault();
					ending.current = true;
					onNamed("key");
				}}
			/>
			<ErrorLine text={action.error} />
		</form>
	);
}
