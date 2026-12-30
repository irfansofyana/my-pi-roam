// The automation kind's page pieces: its make form and its detail/editor view.

import { Button, Heading } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type MakeProps,
	RowList,
	RowNote,
	SwitchRow,
	type ThingViewProps,
	useAction,
	useMakeState,
	useMessages,
	usePageSlot,
	useSelection,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { createContext, type ReactNode, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import styles from "./automations.module.css";
import {
	type AutomationKind,
	DEFAULT_TARGET,
	FIRST_LIMITS,
	type Guardrail,
	type Limits,
	type Preview,
	type ScheduleRule,
	type Settings,
	type SettingsChange,
	type Target,
	type ToolPolicy,
	type Trigger,
	WakeableSessions,
	type WebhookFilter,
} from "./contract.ts";
import { editsOf, isoOf, localInput, type Problem, problemOf, triggerProblem, whenText } from "./form.ts";
import { messages } from "./messages.ts";
import { nextTimes, ScheduleError, zoneOfTrigger } from "./schedule.ts";
import { automationsWeb } from "./web-plugin.ts";

/** What the automation's own view reads. */
export const AUTOMATION_READ = ["settings", "enabled", "status", "name"] as const;

/** A person's edits to an automation, by its id, until they are saved or discarded: leaving the page keeps them. */
const Edits = automationsWeb.pageSlot<SettingsChange | null>("edits", { initial: null });

/** The input a make sends. */
export type AutomationInput = { readonly settings: Settings; readonly enabled?: boolean };

function browserZone(): string {
	return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

const useTexts = () => useMessages(messages).t;

type Say = ReturnType<typeof useTexts>;

/** What a person does about `problem`. */
function problemText(t: Say, problem: Problem): string {
	switch (problem.say) {
		case "badCron":
			return t("badCron", problem.why);
		case "badNumber":
			return t("badNumber", problem.min, problem.max);
		case "tooLong":
			return t("tooLong", problem.max);
		default:
			return t(problem.say);
	}
}

function defaultSettings(): Settings {
	const timeZone = browserZone();
	return {
		description: "",
		trigger: { kind: "schedule", rule: { kind: "fixed", time: "09:00", days: [], timeZone } },
		prompt: "",
		target: { ...DEFAULT_TARGET },
		limits: { ...FIRST_LIMITS },
	};
}

/** The make form for a new automation. */
export function AutomationMake({ onState, workspace }: MakeProps<AutomationInput>) {
	const { t } = useMessages(messages);
	const [settings, setSettings] = useState<Settings>(() => defaultSettings());
	const name = settings.description.trim() === "" ? "New automation" : settings.description.trim().slice(0, 120);
	useMakeState(onState, () => {
		const problem = problemOf(settings, Date.now());
		if (problem !== undefined) return { kind: "missing", line: problemText(t, problem), name };
		return { kind: "ready", input: { settings, enabled: false }, name };
	}, [settings, name, t]);
	return (
		<div className={styles.form} data-automation-make="">
			<AutomationFields settings={settings} onChange={setSettings} workspace={workspace} />
			<RowNote>{t("secretAfter")}</RowNote>
		</div>
	);
}

/** One automation's view: status, switch, run now, preview, webhook secret and editor. */
export function AutomationScreen({
	held,
	thing,
	workspace,
}: ThingViewProps<typeof AutomationKind, typeof AUTOMATION_READ>) {
	const { t } = useMessages(messages);
	const { settings, enabled, status, name } = held.data;
	const edit = held.can.edit;
	const read = held.can.read;
	const secretCan = held.can.secret;
	const action = useAction(held);
	const saving = useAction(held);
	const [kept, setKept] = usePageSlot(Edits, thing);
	const [saved, setSaved] = useState(false);
	const [preview, setPreview] = useState<Preview>();
	const [secret, setSecret] = useState<string>();
	const fields = useRef<HTMLDivElement>(null);
	const readOnly = edit === undefined;
	const edits = useMemo(
		() => (kept === null || readOnly ? null : editsOf(settings, kept)),
		[kept, readOnly, settings],
	);
	const draft = useMemo<Settings>(() => ({ ...settings, ...edits }), [settings, edits]);
	const problem = edits === null ? undefined : problemOf(draft, Date.now());

	// Edits the automation has caught up with (just saved, or typed back) are none: left behind, they would come back
	// as edits once someone else changes it.
	useEffect(() => {
		if (kept !== null && edits === null && !readOnly) setKept(null);
	}, [kept, edits, readOnly, setKept]);

	const next = useMemo(() => {
		if (draft.trigger.kind !== "schedule") return undefined;
		// The line stays while a field is being mended, so the form below it does not jump.
		if (triggerProblem(draft, Date.now()) !== undefined) return `${t("nextTimes")}: –`;
		const zone = zoneOfTrigger(draft.trigger, browserZone());
		try {
			const times = nextTimes(draft.trigger.rule, Date.now(), 3, browserZone());
			if (times.length === 0) return t("noNextTimes");
			return `${t("nextTimes")}: ${times.map((at) => whenText(at, zone)).join(" · ")} (${zone})`;
		} catch (error) {
			if (error instanceof ScheduleError) return t("noNextTimes");
			throw error;
		}
	}, [draft, t]);

	const change = (settled: Settings) => {
		setSaved(false);
		setKept(editsOf(settings, settled));
	};

	const toggle = async (on: boolean) => {
		if (edit === undefined) return;
		await action.run((ctx) => edit.switchOn({ on }, ctx));
	};

	const runNow = async () => {
		if (edit === undefined) return;
		await action.run((ctx) => edit.runNow({}, ctx));
	};

	const save = async () => {
		if (edit === undefined || edits === null) return;
		if (problem !== undefined) {
			const field = fields.current?.querySelector(`[data-automation-field="${problem.field}"]`);
			(field?.matches("div") ? field.querySelector("input") : (field as HTMLElement | null | undefined))?.focus();
			return;
		}
		const result = await saving.run((ctx) => edit.change(edits, ctx));
		if (result.kind === "done") setSaved(true);
	};

	const doPreview = async () => {
		if (read === undefined) return;
		const result = await action.run((ctx) => read.preview({ change: edits ?? {} }, ctx));
		if (result.kind === "done") setPreview(result.value);
	};

	const makeSecret = async () => {
		if (secretCan === undefined) return;
		const result = await action.run((ctx) => secretCan.newSecret({}, ctx));
		if (result.kind === "done") setSecret(result.value.secret);
	};

	return (
		<div className={`${styles.page} ${styles.view}`} data-automation-view="">
			<div className={styles.head}>
				<Heading className={styles.title} data-automation-name="" level={2}>
					{name}
				</Heading>
				{status.paused ? <span className={styles.badge}>{t("pausedAll")}</span> : null}
			</div>
			{status.off !== "" ? <div className={styles.callout}>{t("offReason", status.off)}</div> : null}
			{status.expiresAt > 0 ? (
				<RowNote data-automation-expires="">{t("expiresAt", whenText(status.expiresAt))}</RowNote>
			) : null}
			<RowList>
				<SwitchRow
					checked={enabled}
					data={{ "data-automation-switch": enabled ? "on" : "off" }}
					description={
						<span data-automation-next="">{status.nextAt > 0 ? whenText(status.nextAt) : t("noNextRun")}</span>
					}
					disabled={edit === undefined || action.pending}
					label={enabled ? t("enabled") : t("disable")}
					onChange={edit === undefined ? undefined : (on) => void toggle(on)}
				/>
			</RowList>
			<div className={styles.actions}>
				<Button
					data-automation-run-now=""
					hierarchy="secondary"
					onClick={() => void runNow()}
					pending={action.pending}
					disabled={edit === undefined}
				>
					{t("runNow")}
				</Button>
				<Button
					data-automation-preview-button=""
					disabled={problem !== undefined}
					hierarchy="tertiary"
					onClick={() => void doPreview()}
				>
					{t("preview")}
				</Button>
			</div>
			<ErrorLine text={action.error} />
			{preview === undefined ? null : (
				<RowList data={{ "data-automation-preview": "" }}>
					<li>
						<RowNote>{`${t("preview")} · ${preview.title}`}</RowNote>
						<pre className={styles.code}>{preview.prompt}</pre>
					</li>
				</RowList>
			)}
			{next === undefined ? null : <RowNote data-automation-times="">{next}</RowNote>}
			<div ref={fields}>
				<AutomationFields
					settings={draft}
					onChange={change}
					problem={problem}
					readOnly={readOnly}
					workspace={workspace}
				/>
			</div>
			{!readOnly ? (
				<>
					<div className={styles.actions}>
						<Button
							data-automation-save=""
							disabled={edits === null}
							hierarchy="primary"
							onClick={() => void save()}
							pending={saving.pending}
						>
							{t("save")}
						</Button>
						{edits === null ? null : (
							<Button data-automation-discard="" hierarchy="tertiary" onClick={() => setKept(null)}>
								{t("discard")}
							</Button>
						)}
						<output className={styles.runMeta} data-automation-save-state="">
							{edits !== null ? t("unsaved") : saved ? t("saved") : ""}
						</output>
					</div>
					<ErrorLine text={saving.error} />
				</>
			) : null}
			{settings.trigger.kind === "webhook" ? (
				<WebhookSection
					auth={settings.trigger.auth}
					hint={status.secretHint}
					path={status.hookPath}
					secret={secret}
					canMakeSecret={secretCan !== undefined}
					onNewSecret={() => void makeSecret()}
					workspace={workspace}
					thing={thing}
				/>
			) : null}
		</div>
	);
}

function WebhookSection({
	auth,
	hint,
	path,
	secret,
	canMakeSecret,
	onNewSecret,
	workspace,
	thing,
}: {
	readonly auth: string;
	readonly hint: string;
	readonly path: string;
	readonly secret: string | undefined;
	readonly canMakeSecret: boolean;
	readonly onNewSecret: () => void;
	readonly workspace: string;
	readonly thing: string;
}) {
	const { t } = useMessages(messages);
	const origin = typeof window === "undefined" ? "" : window.location.origin;
	return (
		<section className={styles.form} data-automation-webhook="" data-workspace={workspace} data-thing={thing}>
			<Heading className={styles.title} level={3}>
				{t("webhookTitle")}
			</Heading>
			<RowNote>{t("webhookNote")}</RowNote>
			<div className={styles.field}>
				<span>{t("webhookUrl")}</span>
				<code className={styles.code}>{`${origin}${path}`}</code>
			</div>
			{auth === "none" ? (
				<RowNote>{t("webhookNone")}</RowNote>
			) : (
				<>
					<RowNote>{hint === "" ? t("noSecret") : t("secretHint", hint)}</RowNote>
					{canMakeSecret ? (
						<Button hierarchy="secondary" onClick={onNewSecret}>
							{t("newSecret")}
						</Button>
					) : null}
					{secret === undefined ? null : <code className={styles.code}>{t("secretShown", secret)}</code>}
				</>
			)}
		</section>
	);
}

const DAY_KEYS = ["day0", "day1", "day2", "day3", "day4", "day5", "day6"] as const;

/** The field to mend, if any: each `Field` says its own. */
const Wrong = createContext<Problem | undefined>(undefined);

/** What is wrong with the field `name`; nothing while it is fine. */
function WrongLine({ name }: { readonly name: string }) {
	const t = useTexts();
	const problem = useContext(Wrong);
	if (problem?.field !== name) return null;
	return (
		<span className={styles.wrong} data-automation-problem={name} role="alert">
			{problemText(t, problem)}
		</span>
	);
}

/** A labelled field; under it, what is wrong with it. `name` is its `data-automation-field`. */
function Field({
	name,
	label,
	children,
}: {
	readonly name: string;
	readonly label: string;
	readonly children: ReactNode;
}) {
	const wrong = useContext(Wrong)?.field === name;
	return (
		// biome-ignore lint/a11y/noLabelWithoutControl: the control is the child each caller gives
		<label className={styles.field} data-wrong={wrong ? "" : undefined}>
			<span>{label}</span>
			{children}
			<WrongLine name={name} />
		</label>
	);
}

/** A number, empty while nothing is typed (`NaN`: `problemOf` asks for one). */
function NumberField({
	name,
	label,
	min,
	max,
	value,
	readOnly,
	onChange,
}: {
	readonly name: string;
	readonly label: string;
	readonly min: number;
	readonly max: number;
	readonly value: number;
	readonly readOnly: boolean;
	readonly onChange: (value: number) => void;
}) {
	return (
		<Field label={label} name={name}>
			<input
				data-automation-field={name}
				disabled={readOnly}
				type="number"
				min={min}
				max={max}
				value={Number.isNaN(value) ? "" : value}
				onChange={(event) => onChange(event.target.value === "" ? Number.NaN : Number(event.target.value))}
			/>
		</Field>
	);
}

/** A time zone, found by typing part of its name. */
function ZoneField({
	value,
	readOnly,
	onChange,
}: {
	readonly value: string;
	readonly readOnly: boolean;
	readonly onChange: (zone: string) => void;
}) {
	const { t } = useMessages(messages);
	const id = useId();
	return (
		<Field label={t("timeZone")} name="time-zone">
			<input
				data-automation-field="time-zone"
				disabled={readOnly}
				list={id}
				type="text"
				value={value}
				placeholder={browserZone()}
				onChange={(event) => onChange(event.target.value)}
			/>
			<datalist id={id}>
				{Intl.supportedValuesOf("timeZone").map((zone) => (
					<option key={zone} value={zone} />
				))}
			</datalist>
		</Field>
	);
}

/** The session to wake, by name, the last used first. */
function SessionField({
	value,
	readOnly,
	onChange,
}: {
	readonly value: Target["session"];
	readonly readOnly: boolean;
	readonly onChange: (session: Target["session"]) => void;
}) {
	const { t } = useMessages(messages);
	const sessions = useSelection(WakeableSessions, { workspace: PI_WORKSPACE });
	const action = useAction();
	const rows = sessions.kind === "ready" ? sessions.rows : [];
	const listed = rows.some((row) => sessionOf(row.row as WorkspaceId) === value);
	return (
		<div className={styles.field}>
			<Field label={t("session")} name="session">
				<select
					data-automation-field="session"
					disabled={readOnly}
					value={value}
					onChange={(event) => onChange(event.target.value as Target["session"])}
				>
					<option disabled value="">
						{t("sessionPick")}
					</option>
					{value === "" || listed ? null : (
						<option value={value}>
							{sessions.kind === "loading" ? t("loading") : t("sessionUnlisted", value)}
						</option>
					)}
					{rows.map((row) => (
						<option key={row.row} value={sessionOf(row.row as WorkspaceId)}>
							{`${row.name} · ${whenText(row.touchedAt)}`}
						</option>
					))}
				</select>
			</Field>
			{sessions.kind === "ready" && sessions.moreAfter && !readOnly ? (
				<Button
					hierarchy="tertiary"
					onClick={() => void action.run((ctx) => sessions.more(ctx))}
					pending={action.pending}
				>
					{t("sessionsMore")}
				</Button>
			) : null}
			<ErrorLine text={sessions.kind === "failed" ? sessions.error : action.error} />
		</div>
	);
}

/** The shared editor fields. */
export function AutomationFields({
	settings,
	onChange,
	problem,
	readOnly = false,
	workspace,
}: {
	readonly settings: Settings;
	readonly onChange: (next: Settings) => void;
	readonly problem?: Problem | undefined;
	readonly readOnly?: boolean;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const existing = settings.target.mode === "existing_session" && settings.target.session !== "";
	const modelWorkspace = existing ? (settings.target.session as unknown as WorkspaceId) : workspace;
	const offered = useSessionModels(modelWorkspace, existing ? "own" : "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });
	const setTrigger = (trigger: Trigger) => set({ trigger });
	const setTarget = (patch: Partial<Target>) => set({ target: { ...settings.target, ...patch } });
	const setLimits = (patch: Partial<Limits>) => set({ limits: { ...settings.limits, ...patch } });
	const zone = browserZone();
	return (
		<Wrong value={problem}>
			<div className={styles.form} data-automation-fields="">
				<Field label={t("description")} name="description">
					<input
						data-automation-field="description"
						disabled={readOnly}
						type="text"
						value={settings.description}
						onChange={(event) => set({ description: event.target.value })}
					/>
				</Field>
				<div className={styles.inline}>
					<Field label={t("trigger")} name="trigger-kind">
						<select
							data-automation-field="trigger-kind"
							disabled={readOnly}
							value={settings.trigger.kind}
							onChange={(event) => {
								if (event.target.value === "webhook") {
									setTrigger({ kind: "webhook", auth: "token", filters: [] });
								} else {
									setTrigger({
										kind: "schedule",
										rule: { kind: "fixed", time: "09:00", days: [], timeZone: zone },
									});
								}
							}}
						>
							<option value="schedule">{t("triggerSchedule")}</option>
							<option value="webhook">{t("triggerWebhook")}</option>
						</select>
					</Field>
					{settings.trigger.kind === "schedule" ? (
						<Field label={t("when")} name="rule-kind">
							<select
								data-automation-field="rule-kind"
								disabled={readOnly}
								value={settings.trigger.rule.kind}
								onChange={(event) => {
									const kind = event.target.value as ScheduleRule["kind"];
									let rule: ScheduleRule;
									if (kind === "once")
										rule = { kind: "once", at: new Date(Date.now() + 3_600_000).toISOString() };
									else if (kind === "interval") rule = { kind: "interval", minutes: 60 };
									else if (kind === "fixed") rule = { kind: "fixed", time: "09:00", days: [], timeZone: zone };
									else rule = { kind: "cron", expression: "0 9 * * 1-5", timeZone: zone };
									setTrigger({ kind: "schedule", rule });
								}}
							>
								<option value="once">{t("whenOnce")}</option>
								<option value="interval">{t("whenInterval")}</option>
								<option value="fixed">{t("whenFixed")}</option>
								<option value="cron">{t("whenCron")}</option>
							</select>
						</Field>
					) : (
						<Field label={t("auth")} name="webhook-auth">
							<select
								data-automation-field="webhook-auth"
								disabled={readOnly}
								value={settings.trigger.auth}
								onChange={(event) =>
									setTrigger({
										...(settings.trigger as Extract<Trigger, { kind: "webhook" }>),
										auth: event.target.value as Extract<Trigger, { kind: "webhook" }>["auth"],
									})
								}
							>
								<option value="token">{t("authToken")}</option>
								<option value="hmac-sha256">{t("authHmac")}</option>
								<option value="standard-webhooks">{t("authStandard")}</option>
								<option value="none">{t("authNone")}</option>
							</select>
						</Field>
					)}
				</div>
				{settings.trigger.kind === "schedule" ? (
					<ScheduleFields
						readOnly={readOnly}
						rule={settings.trigger.rule}
						onChange={(rule) => setTrigger({ kind: "schedule", rule })}
					/>
				) : (
					<WebhookFields
						readOnly={readOnly}
						trigger={settings.trigger}
						onChange={(trigger) => setTrigger(trigger)}
					/>
				)}
				<Field label={t("prompt")} name="prompt">
					<textarea
						data-automation-field="prompt"
						disabled={readOnly}
						rows={5}
						value={settings.prompt}
						onChange={(event) => set({ prompt: event.target.value })}
					/>
				</Field>
				<div className={styles.inline}>
					<Field label={t("target")} name="target-mode">
						<select
							data-automation-field="target-mode"
							disabled={readOnly}
							value={settings.target.mode}
							onChange={(event) => setTarget({ mode: event.target.value as Target["mode"] })}
						>
							<option value="new_session">{t("targetNew")}</option>
							<option value="existing_session">{t("targetExisting")}</option>
						</select>
					</Field>
					{settings.target.mode === "existing_session" ? (
						<SessionField
							readOnly={readOnly}
							value={settings.target.session}
							onChange={(session) => setTarget({ session })}
						/>
					) : null}
					<Field label={t("tools")} name="tools">
						<select
							data-automation-field="tools"
							disabled={readOnly}
							value={settings.target.tools}
							onChange={(event) => setTarget({ tools: event.target.value as ToolPolicy })}
						>
							<option value="read">{t("toolsRead")}</option>
							<option value="standard">{t("toolsStandard")}</option>
							<option value="full">{t("toolsFull")}</option>
						</select>
					</Field>
					{settings.target.tools === "standard" ? (
						<Field label={t("guardrail")} name="guardrail">
							<select
								data-automation-field="guardrail"
								disabled={readOnly}
								value={settings.target.guardrail}
								onChange={(event) => setTarget({ guardrail: event.target.value as Guardrail })}
							>
								<option value="ask">{t("guardrailAsk")}</option>
								<option value="deny">{t("guardrailDeny")}</option>
							</select>
						</Field>
					) : null}
				</div>
				<div className={styles.inline}>
					{settings.target.mode === "new_session" ? (
						<Field label={t("title")} name="title">
							<input
								data-automation-field="title"
								disabled={readOnly}
								type="text"
								value={settings.target.title}
								onChange={(event) => setTarget({ title: event.target.value })}
							/>
						</Field>
					) : null}
					{settings.target.mode === "existing_session" ? (
						<Field label={t("delivery")} name="delivery">
							<select
								data-automation-field="delivery"
								disabled={readOnly}
								value={settings.target.delivery}
								onChange={(event) => setTarget({ delivery: event.target.value as Target["delivery"] })}
							>
								<option value="followUp">{t("deliveryFollowUp")}</option>
								<option value="steer">{t("deliverySteer")}</option>
							</select>
						</Field>
					) : null}
					{settings.trigger.kind === "schedule" ? (
						<NumberField
							label={t("catchUpHours")}
							name="catch-up"
							min={0}
							max={168}
							readOnly={readOnly}
							value={settings.limits.catchUpHours}
							onChange={(catchUpHours) => setLimits({ catchUpHours })}
						/>
					) : null}
					{settings.trigger.kind === "webhook" ? (
						<NumberField
							label={t("perHour")}
							name="per-hour"
							min={1}
							max={600}
							readOnly={readOnly}
							value={settings.limits.perHour}
							onChange={(perHour) => setLimits({ perHour })}
						/>
					) : null}
				</div>
				<div className={styles.field}>
					<span>{t("model")}</span>
					<ModelPicker
						models={models}
						onChange={readOnly ? undefined : (model) => setTarget({ model })}
						onNone={readOnly ? undefined : () => setTarget({ model: null })}
						value={settings.target.model}
						variant="field"
					/>
				</div>
				<RowNote>{t("modelDefaultNote")}</RowNote>
			</div>
		</Wrong>
	);
}

function ScheduleFields({
	rule,
	onChange,
	readOnly,
}: {
	readonly rule: ScheduleRule;
	readonly onChange: (rule: ScheduleRule) => void;
	readonly readOnly: boolean;
}) {
	const { t } = useMessages(messages);
	if (rule.kind === "once") {
		return (
			<Field label={t("onceAt")} name="once-at">
				<input
					data-automation-field="once-at"
					disabled={readOnly}
					type="datetime-local"
					value={localInput(rule.at)}
					onChange={(event) => onChange({ ...rule, at: isoOf(event.target.value) })}
				/>
			</Field>
		);
	}
	if (rule.kind === "interval") {
		return (
			<NumberField
				label={t("minutes")}
				name="minutes"
				min={5}
				max={525_600}
				readOnly={readOnly}
				value={rule.minutes}
				onChange={(minutes) => onChange({ ...rule, minutes })}
			/>
		);
	}
	if (rule.kind === "fixed") {
		return (
			<div className={styles.inline}>
				<Field label={t("time")} name="time">
					<input
						data-automation-field="time"
						disabled={readOnly}
						type="time"
						value={rule.time}
						onChange={(event) => onChange({ ...rule, time: event.target.value })}
					/>
				</Field>
				<ZoneField
					readOnly={readOnly}
					value={rule.timeZone}
					onChange={(timeZone) => onChange({ ...rule, timeZone })}
				/>
				<div className={styles.field}>
					<span>{t("days")}</span>
					<div className={styles.actions}>
						{[0, 1, 2, 3, 4, 5, 6].map((day) => (
							<label className={styles.check} key={day}>
								<input
									type="checkbox"
									disabled={readOnly}
									checked={rule.days.includes(day)}
									onChange={(event) => {
										const days = event.target.checked
											? [...rule.days, day].sort((a, b) => a - b)
											: rule.days.filter((each) => each !== day);
										onChange({ ...rule, days });
									}}
								/>
								{t(DAY_KEYS[day] ?? "day0")}
							</label>
						))}
					</div>
					{rule.days.length === 0 ? <RowNote>{t("daysNone")}</RowNote> : null}
				</div>
			</div>
		);
	}
	return (
		<div className={styles.inline}>
			<Field label={t("cron")} name="cron">
				<input
					data-automation-field="cron"
					disabled={readOnly}
					type="text"
					value={rule.expression}
					onChange={(event) => onChange({ ...rule, expression: event.target.value })}
				/>
			</Field>
			<ZoneField
				readOnly={readOnly}
				value={rule.timeZone}
				onChange={(timeZone) => onChange({ ...rule, timeZone })}
			/>
		</div>
	);
}

function WebhookFields({
	trigger,
	onChange,
	readOnly,
}: {
	readonly trigger: Extract<Trigger, { kind: "webhook" }>;
	readonly onChange: (trigger: Trigger) => void;
	readonly readOnly: boolean;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			<div className={styles.inline}>
				<Field label={t("dedupeKey")} name="dedupe-key">
					<input
						data-automation-field="dedupe-key"
						disabled={readOnly}
						type="text"
						value={trigger.dedupeKey ?? ""}
						onChange={(event) =>
							onChange({
								...trigger,
								...(event.target.value === "" ? { dedupeKey: undefined } : { dedupeKey: event.target.value }),
							})
						}
					/>
				</Field>
				<Field label={t("coalesceKey")} name="coalesce-key">
					<input
						data-automation-field="coalesce-key"
						disabled={readOnly}
						type="text"
						value={trigger.coalesceKey ?? ""}
						onChange={(event) =>
							onChange({
								...trigger,
								...(event.target.value === ""
									? { coalesceKey: undefined }
									: { coalesceKey: event.target.value }),
							})
						}
					/>
				</Field>
				<NumberField
					label={t("coalesceSeconds")}
					name="coalesce-seconds"
					min={10}
					max={3_600}
					readOnly={readOnly}
					value={trigger.coalesceSeconds ?? 120}
					onChange={(coalesceSeconds) => onChange({ ...trigger, coalesceSeconds })}
				/>
			</div>
			<div className={styles.form} data-automation-field="filters" data-automation-filters="">
				<div className={styles.inline}>
					<span>{t("filters")}</span>
					{readOnly ? null : (
						<Button
							hierarchy="tertiary"
							onClick={() => onChange({ ...trigger, filters: [...trigger.filters, { path: "", equals: "" }] })}
						>
							{t("filterAdd")}
						</Button>
					)}
				</div>
				<RowNote>{t("filtersNote")}</RowNote>
				<WrongLine name="filters" />
				{trigger.filters.map((filter, index) => {
					const mode = filter.in === undefined ? "equals" : "in";
					const value = filter.in !== undefined ? filter.in.join(", ") : (filter.equals ?? "");
					const replace = (next: WebhookFilter) =>
						onChange({ ...trigger, filters: trigger.filters.map((each, at) => (at === index ? next : each)) });
					return (
						// biome-ignore lint/suspicious/noArrayIndexKey: filter rows are positional and edited in place
						<div className={styles.inline} data-automation-filter={index} key={index}>
							<label className={styles.field}>
								<span>{t("filterPath")}</span>
								<input
									data-automation-filter-path={index}
									disabled={readOnly}
									type="text"
									value={filter.path}
									onChange={(event) =>
										replace(
											filter.in !== undefined
												? { path: event.target.value, in: filter.in }
												: { path: event.target.value, equals: filter.equals ?? "" },
										)
									}
								/>
							</label>
							<label className={styles.field}>
								<span>{t("filterMode")}</span>
								<select
									data-automation-filter-mode={index}
									disabled={readOnly}
									value={mode}
									onChange={(event) => {
										if (event.target.value === "in")
											replace({
												path: filter.path,
												in:
													filter.equals === undefined || filter.equals === ""
														? []
														: filter.equals
																.split(",")
																.map((part) => part.trim())
																.filter((part) => part !== ""),
											});
										else replace({ path: filter.path, equals: filter.in?.join(", ") ?? "" });
									}}
								>
									<option value="equals">{t("filterEquals")}</option>
									<option value="in">{t("filterIn")}</option>
								</select>
							</label>
							<label className={styles.field}>
								<span>{mode === "in" ? t("filterIn") : t("filterEquals")}</span>
								<input
									data-automation-filter-value={index}
									disabled={readOnly}
									type="text"
									value={value}
									onChange={(event) =>
										replace(
											filter.in !== undefined
												? {
														path: filter.path,
														in: event.target.value
															.split(",")
															.map((part) => part.trim())
															.filter((part) => part !== ""),
													}
												: { path: filter.path, equals: event.target.value },
										)
									}
								/>
							</label>
							{readOnly ? null : (
								<Button
									hierarchy="tertiary"
									onClick={() =>
										onChange({ ...trigger, filters: trigger.filters.filter((_, at) => at !== index) })
									}
								>
									{t("filterRemove")}
								</Button>
							)}
						</div>
					);
				})}
			</div>
		</>
	);
}
