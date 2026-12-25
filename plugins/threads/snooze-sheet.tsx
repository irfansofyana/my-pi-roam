// The snooze sheet: the quick choices (half an hour, an hour, tomorrow 9:00, next Monday 9:00, indefinitely), the
// spans in hours (1–24) and days (1–14), and a custom local date and time. The rail owns it; a row's `Snooze…` menu
// item only says whom to ask (`asking.ts`), because a menu item runs outside React and a menu is a sheet on a phone.

import { Button } from "@earendil-works/elanor-react";
import {
	ActionRow,
	ErrorLine,
	RowHeading,
	RowList,
	SheetFrame,
	useAction,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { type Asking, ask, currentAsking, useAsking } from "./asking.ts";
import { snooze } from "./filing.ts";
import { heldMarks } from "./marks-held.ts";
import { messages } from "./messages.ts";
import {
	fieldTime,
	fieldValue,
	HOUR,
	inDays,
	inHours,
	MAX_DAYS,
	MAX_HOURS,
	type QuickId,
	quickChoices,
} from "./presets.ts";
import styles from "./threads.module.css";

/** The sheet's id among the host's sheets. */
const SHEET = "snooze";

type QuickLabelKey = "snooze30m" | "snooze1h" | "snoozeTomorrow" | "snoozeNextMonday" | "snoozeIndefinite";

const QUICK_LABELS: Readonly<Record<QuickId, QuickLabelKey>> = {
	halfHour: "snooze30m",
	hour: "snooze1h",
	tomorrow: "snoozeTomorrow",
	nextMonday: "snoozeNextMonday",
	indefinite: "snoozeIndefinite",
};

/** Shows the snooze sheet while a row asked for one; mounted in the rail, which stays mounted. */
export function SnoozeHost() {
	const asking = useAsking();
	const sheet = useSheet();
	const { t } = useMessages(messages);
	useEffect(() => {
		if (asking === undefined) return;
		sheet.open(SHEET, {
			ended: () => {
				if (currentAsking()?.session === asking.session) ask(undefined);
			},
		});
	}, [asking, sheet]);
	if (asking === undefined || !sheet.isOpen(SHEET)) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("snoozeTitle", asking.name)}>
			<SnoozeBody asking={asking} close={sheet.close} key={asking.session} />
		</SheetFrame>
	);
}

type Step = "quick" | "hours" | "days" | "custom";

/** The sheet's content: the quick choices, a span grid, or the custom date and time. */
function SnoozeBody({ asking, close }: { readonly asking: Asking; readonly close: () => void }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [step, setStep] = useState<Step>("quick");
	const [custom, setCustom] = useState(() => fieldValue(Date.now() + HOUR));
	const [problem, setProblem] = useState<string | undefined>();
	const now = Date.now();
	const pick = (until: number) => {
		setProblem(undefined);
		void action
			.run((ctx) => snooze(heldMarks(), asking.session, asking.failed, until, ctx))
			.then((result) => {
				if (result.kind === "done") close();
				else if (result.kind === "failed") setProblem(result.error);
			});
	};
	const customTime = fieldTime(custom);
	const customOk = customTime !== undefined && customTime > now;
	return (
		<div className={styles.snoozeBody}>
			{step === "quick" ? (
				<>
					<RowList>
						{quickChoices(now).map((choice) => (
							<ActionRow
								key={choice.id}
								label={t(QUICK_LABELS[choice.id])}
								onChoose={() => pick(choice.until)}
							/>
						))}
					</RowList>
					<RowHeading>{t("snoozeIn")}</RowHeading>
					<RowList>
						<ActionRow label={t("snoozeHoursTitle")} onChoose={() => setStep("hours")} />
						<ActionRow label={t("snoozeDaysTitle")} onChoose={() => setStep("days")} />
						<ActionRow label={t("snoozeCustom")} onChoose={() => setStep("custom")} />
					</RowList>
				</>
			) : null}
			{step === "hours" ? (
				<>
					<RowHeading>{t("snoozeHoursTitle")}</RowHeading>
					<div className={styles.grid}>
						{Array.from({ length: MAX_HOURS }, (_, index) => index + 1).map((count) => (
							<Button hierarchy="tertiary" key={count} onClick={() => pick(inHours(count))}>
								{t("snoozeHours", count)}
							</Button>
						))}
					</div>
				</>
			) : null}
			{step === "days" ? (
				<>
					<RowHeading>{t("snoozeDaysTitle")}</RowHeading>
					<div className={styles.grid}>
						{Array.from({ length: MAX_DAYS }, (_, index) => index + 1).map((count) => (
							<Button hierarchy="tertiary" key={count} onClick={() => pick(inDays(count))}>
								{t("snoozeDays", count)}
							</Button>
						))}
					</div>
				</>
			) : null}
			{step === "custom" ? (
				<>
					<RowHeading>{t("snoozeCustomTitle")}</RowHeading>
					<div className={styles.custom}>
						<input
							className={styles.customInput}
							onChange={(event) => setCustom(event.target.value)}
							type="datetime-local"
							value={custom}
						/>
						<Button
							disabled={!customOk || action.pending}
							hierarchy="primary"
							onClick={() => {
								if (customOk && customTime !== undefined) pick(customTime);
							}}
						>
							{t("snoozeCustomConfirm")}
						</Button>
					</div>
					{customOk ? null : <p className={styles.empty}>{t("snoozeUnavailable")}</p>}
				</>
			) : null}
			{step === "quick" ? null : (
				<Button hierarchy="tertiary" onClick={() => setStep("quick")}>
					{t("snoozeBack")}
				</Button>
			)}
			<ErrorLine text={problem ?? action.error} />
		</div>
	);
}
