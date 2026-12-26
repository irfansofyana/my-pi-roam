// The automation kind's page pieces: its make form and its detail/editor view.

import { Button, Heading } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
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
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useEffect, useMemo, useState } from "react";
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
	type Target,
	type ToolPolicy,
	type Trigger,
	type WebhookFilter,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { nextTimes, ScheduleError, zoneOfTrigger } from "./schedule.ts";

/** What the automation's own view reads. */
export const AUTOMATION_READ = ["settings", "enabled", "status", "name"] as const;

/** The input a make sends. */
export type AutomationInput = { readonly settings: Settings; readonly enabled?: boolean };

function browserZone(): string {
	return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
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
		if (settings.prompt.trim() === "") return { kind: "missing", line: t("noPrompt"), name };
		if (settings.target.mode === "existing_session" && settings.target.session === "")
			return { kind: "missing", line: t("noTargetSession"), name };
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
	const [draft, setDraft] = useState<Settings>(settings);
	const [preview, setPreview] = useState<Preview>();
	const [secret, setSecret] = useState<string>();
	const readOnly = edit === undefined;

	useEffect(() => {
		setDraft(settings);
	}, [settings]);

	const next = useMemo(() => {
		if (draft.trigger.kind !== "schedule") return { times: [] as string[], zone: "" };
		const zone = zoneOfTrigger(draft.trigger, browserZone());
		try {
			const times = nextTimes(draft.trigger.rule, Date.now(), 3, browserZone()).map((at) =>
				new Date(at).toLocaleString(),
			);
			return { times, zone };
		} catch (error) {
			if (error instanceof ScheduleError) return { times: [] as string[], zone, error: error.message };
			throw error;
		}
	}, [draft.trigger]);

	const toggle = async (on: boolean) => {
		if (edit === undefined) return;
		await action.run((ctx) => edit.switchOn({ on }, ctx));
	};

	const runNow = async () => {
		if (edit === undefined) return;
		await action.run((ctx) => edit.runNow({}, ctx));
	};

	const save = async () => {
		if (edit === undefined) return;
		await action.run((ctx) => edit.change(draft, ctx));
	};

	const doPreview = async () => {
		if (read === undefined) return;
		const result = await action.run((ctx) => read.preview({ change: draft }, ctx));
		if (result.kind === "done") setPreview(result.value);
	};

	const makeSecret = async () => {
		if (secretCan === undefined) return;
		const result = await action.run((ctx) => secretCan.newSecret({}, ctx));
		if (result.kind === "done") setSecret(result.value.secret);
	};

	const zone = next.zone;
	const problem = "error" in next ? String(next.error) : "";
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
				<RowNote data-automation-expires="">{t("expiresAt", new Date(status.expiresAt).toLocaleString())}</RowNote>
			) : null}
			<RowList>
				<SwitchRow
					checked={enabled}
					data={{ "data-automation-switch": enabled ? "on" : "off" }}
					description={
						<span data-automation-next="">
							{status.nextAt > 0 ? new Date(status.nextAt).toLocaleString() : t("noNextRun")}
						</span>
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
				<Button data-automation-preview-button="" hierarchy="tertiary" onClick={() => void doPreview()}>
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
			{next.times.length > 0 ? (
				<RowNote data-automation-times="">{`${t("nextTimes")}: ${next.times.join(" · ")} (${zone})`}</RowNote>
			) : problem !== "" ? (
				<RowNote>{problem}</RowNote>
			) : null}
			{settings.trigger.kind === "schedule" ? (
				<RowNote>{`${t("timeZone")}: ${zone || browserZone()}`}</RowNote>
			) : null}
			<AutomationFields settings={draft} onChange={setDraft} readOnly={readOnly} workspace={workspace} />
			{!readOnly ? (
				<div className={styles.actions}>
					<Button data-automation-save="" hierarchy="primary" onClick={() => void save()} pending={action.pending}>
						{t("save")}
					</Button>
				</div>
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

/** The shared editor fields. */
export function AutomationFields({
	settings,
	onChange,
	readOnly = false,
	workspace,
}: {
	readonly settings: Settings;
	readonly onChange: (next: Settings) => void;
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
		<div className={styles.form} data-automation-fields="">
			<label className={styles.field}>
				<span>{t("description")}</span>
				<input
					data-automation-field="description"
					disabled={readOnly}
					type="text"
					value={settings.description}
					onChange={(event) => set({ description: event.target.value })}
				/>
			</label>
			<div className={styles.inline}>
				<label className={styles.field}>
					<span>{t("trigger")}</span>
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
				</label>
				{settings.trigger.kind === "schedule" ? (
					<label className={styles.field}>
						<span>{t("when")}</span>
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
					</label>
				) : (
					<label className={styles.field}>
						<span>{t("auth")}</span>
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
					</label>
				)}
			</div>
			{settings.trigger.kind === "schedule" ? (
				<ScheduleFields
					readOnly={readOnly}
					rule={settings.trigger.rule}
					zone={zone}
					onChange={(rule) => setTrigger({ kind: "schedule", rule })}
				/>
			) : (
				<WebhookFields readOnly={readOnly} trigger={settings.trigger} onChange={(trigger) => setTrigger(trigger)} />
			)}
			<label className={styles.field}>
				<span>{t("prompt")}</span>
				<textarea
					data-automation-field="prompt"
					disabled={readOnly}
					rows={5}
					value={settings.prompt}
					onChange={(event) => set({ prompt: event.target.value })}
				/>
			</label>
			<div className={styles.inline}>
				<label className={styles.field}>
					<span>{t("target")}</span>
					<select
						data-automation-field="target-mode"
						disabled={readOnly}
						value={settings.target.mode}
						onChange={(event) => setTarget({ mode: event.target.value as Target["mode"] })}
					>
						<option value="new_session">{t("targetNew")}</option>
						<option value="existing_session">{t("targetExisting")}</option>
					</select>
				</label>
				{settings.target.mode === "existing_session" ? (
					<label className={styles.field}>
						<span>{t("sessionId")}</span>
						<input
							data-automation-field="session"
							disabled={readOnly}
							type="text"
							value={settings.target.session}
							onChange={(event) => setTarget({ session: event.target.value as Target["session"] })}
						/>
					</label>
				) : null}
				<label className={styles.field}>
					<span>{t("tools")}</span>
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
				</label>
				<label className={styles.field}>
					<span>{t("guardrail")}</span>
					<select
						data-automation-field="guardrail"
						disabled={readOnly}
						value={settings.target.guardrail}
						onChange={(event) => setTarget({ guardrail: event.target.value as Guardrail })}
					>
						<option value="ask">{t("guardrailAsk")}</option>
						<option value="deny">{t("guardrailDeny")}</option>
					</select>
				</label>
			</div>
			<div className={styles.inline}>
				<label className={styles.field}>
					<span>{t("title")}</span>
					<input
						data-automation-field="title"
						disabled={readOnly}
						type="text"
						value={settings.target.title}
						onChange={(event) => setTarget({ title: event.target.value })}
					/>
				</label>
				<label className={styles.field}>
					<span>{t("delivery")}</span>
					<select
						data-automation-field="delivery"
						disabled={readOnly}
						value={settings.target.delivery}
						onChange={(event) => setTarget({ delivery: event.target.value as Target["delivery"] })}
					>
						<option value="followUp">{t("deliveryFollowUp")}</option>
						<option value="steer">{t("deliverySteer")}</option>
					</select>
				</label>
				<label className={styles.field}>
					<span>{t("catchUpHours")}</span>
					<input
						data-automation-field="catch-up"
						disabled={readOnly}
						type="number"
						min={0}
						max={168}
						value={settings.limits.catchUpHours}
						onChange={(event) => setLimits({ catchUpHours: Number(event.target.value) || 0 })}
					/>
				</label>
				<label className={styles.field}>
					<span>{t("perHour")}</span>
					<input
						data-automation-field="per-hour"
						disabled={readOnly}
						type="number"
						min={1}
						max={600}
						value={settings.limits.perHour}
						onChange={(event) => setLimits({ perHour: Number(event.target.value) || 1 })}
					/>
				</label>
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
	);
}

function ScheduleFields({
	rule,
	zone,
	onChange,
	readOnly,
}: {
	readonly rule: ScheduleRule;
	readonly zone: string;
	readonly onChange: (rule: ScheduleRule) => void;
	readonly readOnly: boolean;
}) {
	const { t } = useMessages(messages);
	if (rule.kind === "once") {
		return (
			<label className={styles.field}>
				<span>{t("onceAt")}</span>
				<input
					data-automation-field="once-at"
					disabled={readOnly}
					type="text"
					value={rule.at}
					onChange={(event) => onChange({ ...rule, at: event.target.value })}
				/>
			</label>
		);
	}
	if (rule.kind === "interval") {
		return (
			<label className={styles.field}>
				<span>{t("minutes")}</span>
				<input
					data-automation-field="minutes"
					disabled={readOnly}
					type="number"
					min={5}
					max={525600}
					value={rule.minutes}
					onChange={(event) => onChange({ ...rule, minutes: Number(event.target.value) || 5 })}
				/>
			</label>
		);
	}
	if (rule.kind === "fixed") {
		return (
			<div className={styles.inline}>
				<label className={styles.field}>
					<span>{t("time")}</span>
					<input
						data-automation-field="time"
						disabled={readOnly}
						type="text"
						value={rule.time}
						onChange={(event) => onChange({ ...rule, time: event.target.value })}
					/>
				</label>
				<label className={styles.field}>
					<span>{t("timeZone")}</span>
					<input
						data-automation-field="time-zone"
						disabled={readOnly}
						type="text"
						value={rule.timeZone}
						placeholder={zone}
						onChange={(event) => onChange({ ...rule, timeZone: event.target.value })}
					/>
				</label>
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
				</div>
			</div>
		);
	}
	return (
		<div className={styles.inline}>
			<label className={styles.field}>
				<span>{t("cron")}</span>
				<input
					data-automation-field="cron"
					disabled={readOnly}
					type="text"
					value={rule.expression}
					onChange={(event) => onChange({ ...rule, expression: event.target.value })}
				/>
			</label>
			<label className={styles.field}>
				<span>{t("timeZone")}</span>
				<input
					data-automation-field="time-zone"
					disabled={readOnly}
					type="text"
					value={rule.timeZone}
					placeholder={zone}
					onChange={(event) => onChange({ ...rule, timeZone: event.target.value })}
				/>
			</label>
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
				<label className={styles.field}>
					<span>{t("dedupeKey")}</span>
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
				</label>
				<label className={styles.field}>
					<span>{t("coalesceKey")}</span>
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
				</label>
				<label className={styles.field}>
					<span>{t("coalesceSeconds")}</span>
					<input
						data-automation-field="coalesce-seconds"
						disabled={readOnly}
						type="number"
						min={10}
						max={3600}
						value={trigger.coalesceSeconds ?? 120}
						onChange={(event) => onChange({ ...trigger, coalesceSeconds: Number(event.target.value) || 120 })}
					/>
				</label>
			</div>
			<div className={styles.form} data-automation-filters="">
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
