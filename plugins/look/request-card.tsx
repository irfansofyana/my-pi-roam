// Above the card of a request that waits for the person: the mark and "Needs your input".

import { RequestCard, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComponentProps, ComponentType } from "react";
import { wrap } from "./built-in.ts";
import { messages } from "./messages.ts";
import styles from "./request-card.module.css";
import { useNeedsMe } from "./waiting.tsx";

type Props = ComponentProps<typeof RequestCard>;

export const requestCard = wrap(
	RequestCard,
	(BuiltIn: ComponentType<Props>) =>
		function Card(props: Props) {
			const { t } = useMessages(messages);
			const needsMe = useNeedsMe(props.request);
			return (
				<div className={styles.request} data-look-request={needsMe ? "open" : "over"}>
					{needsMe ? (
						<p className={styles.needs} data-look-needs-input="">
							<span>{t("needsInput")}</span>
						</p>
					) : null}
					<BuiltIn {...props} />
				</div>
			);
		},
);
