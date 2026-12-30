// What the page adds to a drawing, in its stage's bar: a link its app asked for, shown whole before it is opened, and
// Done while the drawing has the whole window.

import { Button } from "@earendil-works/elanor-react";
import { createPortal, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import styles from "./excalidraw.module.css";
import { messages } from "./messages.ts";
import type { Stage, StageState } from "./stage.ts";
import type { SessionDrawings } from "./use-drawings.ts";

/** Makes the page the owner of `stage` while it is drawn, and draws its bar. */
export function StageBar({ stage, drawings }: { readonly stage: Stage; readonly drawings: SessionDrawings }) {
	const { t } = useMessages(messages);
	const [link, setLink] = useState<string>();
	const [whole, setWhole] = useState(false);
	const [state, setState] = useState<StageState>("loading");
	const { reachable } = drawings;
	// The newest of each, whenever the app asks.
	const address = useEffectEvent(drawings.owner.address);
	const call = useEffectEvent(drawings.owner.call);
	const changed = useEffectEvent(drawings.owner.changed);
	useEffect(() => {
		if (!reachable) return;
		const owner = {
			address: () => address(),
			state: setState,
			call: (...args: Parameters<typeof call>) => call(...args),
			changed: (...args: Parameters<typeof changed>) => changed(...args),
			link: setLink,
			whole: setWhole,
		};
		stage.owner = owner;
		return () => {
			// The next owner may be there already: a drawing's card takes over from the live view.
			if (stage.owner === owner) stage.owner = undefined;
		};
	}, [stage, reachable]);
	return createPortal(
		<>
			{state === "listening" ? null : (
				<output className={styles.wait}>{state === "loading" ? t("loading") : state.failed}</output>
			)}
			{link === undefined ? null : (
				<div className={styles.ask} role="alert" data-excalidraw-link="">
					<span className={styles.askWords}>
						{t("openLink")} <strong>{link}</strong>
					</span>
					<Button density="compact" hierarchy="tertiary" onClick={() => setLink(undefined)}>
						{t("cancel")}
					</Button>
					<a
						className={styles.askOpen}
						href={link}
						target="_blank"
						rel="noopener noreferrer"
						onClick={() => setLink(undefined)}
					>
						{t("open")}
					</a>
				</div>
			)}
			{whole ? (
				<div className={styles.done}>
					<Button
						density="compact"
						hierarchy="primary"
						data-excalidraw-done=""
						onClick={() => stage.setWhole(false)}
					>
						{t("done")}
					</Button>
				</div>
			) : null}
		</>,
		stage.bar,
	);
}
