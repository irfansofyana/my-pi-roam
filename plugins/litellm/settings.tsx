// The "This Pi → LiteLLM gateways" row and its sheet: the gateways the plugin made, adding one, and for each its
// address and keys, refreshing its models, per-model API and cost overrides, and the key's usage from the gateway's
// ledger. Keys typed go only to the server's GatewayAdmin, which encrypts them into Pi's vault; none is ever shown back.

import { Button, Form, Stack } from "@earendil-works/elanor-react";
import type { Context, ThingId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	InputRow,
	KeyIcon,
	RowNote,
	RowSheet,
	useAction,
	useHeld,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { ModelOverride } from "./contract.ts";
import styles from "./litellm-settings.module.css";
import { messages } from "./messages.ts";
import { GatewayAdmin, type GatewayDetail, type GatewayList, type ModelView, type UsageAnswer } from "./own.ts";

/** GatewayAdmin has no followed member: its methods only. */
const NOTHING_READ = [] as const;

/** What the row and its sheet call on GatewayAdmin (the plain access). */
type AdminAccess = {
	readonly list: (args: object, context: Context) => Promise<GatewayList>;
	readonly detail: (args: { readonly provider: ThingId }, context: Context) => Promise<GatewayDetail>;
	readonly add: (
		args: { readonly name: string; readonly baseUrl: string; readonly apiKey: string; readonly adminKey?: string },
		context: Context,
	) => Promise<GatewayDetail>;
	readonly configure: (
		args: {
			readonly provider: ThingId;
			readonly baseUrl?: string;
			readonly apiKey?: string;
			readonly adminKey?: string;
			readonly clearAdminKey?: boolean;
		},
		context: Context,
	) => Promise<GatewayDetail>;
	readonly refresh: (args: { readonly provider: ThingId }, context: Context) => Promise<GatewayDetail>;
	readonly override: (
		args: { readonly provider: ThingId; readonly model: string; readonly override: ModelOverride | null },
		context: Context,
	) => Promise<GatewayDetail>;
	readonly remove: (args: { readonly provider: ThingId }, context: Context) => Promise<GatewayList>;
	readonly usage: (args: { readonly provider: ThingId }, context: Context) => Promise<UsageAnswer>;
};

/** A number as money: two decimals for dollars, up to six for small amounts. */
function money(value: number): string {
	return `$${Math.abs(value) >= 0.01 ? value.toFixed(2) : value.toFixed(6).replace(/0+$/, "")}`;
}

/** A price per million tokens, short. */
function price(value: number): string {
	return String(Number(value.toFixed(4)));
}

/** A token count, short: 200000 -> 200k, 8192 -> 8.2k. */
function tokens(value: number): string {
	if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(2))}M`;
	if (value >= 1_000) return `${Number((value / 1_000).toFixed(1))}k`;
	return String(value);
}

/** A time (epoch ms) as a short local date and time. */
function when(at: number): string {
	return new Date(at).toLocaleString();
}

/** The "This Pi → LiteLLM gateways" row: owners open a sheet to add and configure gateways. */
export function LitellmSettingsRow() {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const hold = useHeld(GatewayAdmin, {}, NOTHING_READ);
	const admin = hold.kind === "ready" ? (hold.held.plain as AdminAccess) : undefined;
	const reading = useAction();
	const [list, setList] = useState<GatewayList>();
	useEffect(() => {
		if (admin === undefined) return;
		let current = true;
		void reading
			.overlap((ctx) => admin.list({}, ctx))
			.then((answer) => {
				if (current && answer.kind === "done") setList(answer.value);
			});
		return () => {
			current = false;
		};
	}, [admin, reading.overlap]);
	const count = list === undefined ? undefined : list.gateways.length;
	return (
		<>
			<ValueRow
				data={{ "data-litellm-gateways": "" }}
				Icon={KeyIcon}
				label={t("row")}
				onChoose={admin === undefined ? undefined : () => setOpen(true)}
				value={count === undefined ? undefined : t("rowValue", count)}
			/>
			{open && admin !== undefined ? (
				<RowSheet Icon={KeyIcon} line={null} onClose={() => setOpen(false)} title={t("row")}>
					{() => <GatewaysSheet admin={admin} onList={setList} />}
				</RowSheet>
			) : null}
		</>
	);
}

/** The sheet: the gateway list and the form to add one, or one gateway's page. */
function GatewaysSheet({
	admin,
	onList,
}: {
	readonly admin: AdminAccess;
	readonly onList: (list: GatewayList) => void;
}) {
	const { t } = useMessages(messages);
	const reading = useAction();
	const [list, setList] = useState<GatewayList>();
	const [chosen, setChosen] = useState<ThingId | undefined>(undefined);
	useEffect(() => {
		let current = true;
		void reading
			.overlap((ctx) => admin.list({}, ctx))
			.then((answer) => {
				if (current && answer.kind === "done") {
					setList(answer.value);
					onList(answer.value);
				}
			});
		return () => {
			current = false;
		};
	}, [admin, reading.overlap, onList]);
	const update = (next: GatewayList) => {
		setList(next);
		onList(next);
	};
	if (reading.error !== undefined && list === undefined) return <ErrorLine text={reading.error} />;
	if (list === undefined) return <RowNote>{t("loading")}</RowNote>;
	if (chosen !== undefined) {
		return <GatewayPanel admin={admin} provider={chosen} onBack={() => setChosen(undefined)} onRemoved={update} />;
	}
	return (
		<Stack align="stretch" gap="small" className={styles.sheet} data-litellm-gateways-sheet="">
			<div className={styles.intro}>
				<div className={styles.introMark} aria-hidden="true">
					01
				</div>
				<div className={styles.introCopy}>
					<span className={styles.eyebrow}>GATEWAY REGISTRY</span>
					<RowNote>{t("note")}</RowNote>
				</div>
			</div>
			{list.gateways.length > 0 ? (
				<section className={styles.gatewaySection} aria-label="Configured gateways">
					<div className={styles.sectionHead}>
						<h3 className={styles.sectionTitle}>{t("configuredGateways")}</h3>
						<span className={styles.countBadge}>{list.gateways.length}</span>
					</div>
					<div className={styles.gatewayList}>
						{list.gateways.map((gateway, index) => (
							<button
								className={styles.gatewayCard}
								data-litellm-gateway-open={gateway.provider}
								key={gateway.provider}
								onClick={() => setChosen(gateway.provider)}
								type="button"
							>
								<span className={styles.gatewayIndex}>{String(index + 1).padStart(2, "0")}</span>
								<span className={styles.gatewayDetails}>
									<strong className={styles.gatewayName}>{gateway.name}</strong>
									<span className={styles.gatewayAddress}>{gateway.baseUrl || t("keyNotSet")}</span>
								</span>
								<span className={styles.gatewayCount}>{t("modelCount", gateway.modelCount)}</span>
								<span className={styles.gatewayArrow} aria-hidden="true">
									↗
								</span>
							</button>
						))}
					</div>
				</section>
			) : null}
			<AddForm admin={admin} onAdded={(detail) => setChosen(detail.provider)} />
		</Stack>
	);
}

/** The form that adds a gateway: its name, address, API key and optional admin key. */
function AddForm({
	admin,
	onAdded,
}: {
	readonly admin: AdminAccess;
	readonly onAdded: (detail: GatewayDetail) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [name, setName] = useState("");
	const [baseUrl, setBaseUrl] = useState("");
	const [apiKey, setApiKey] = useState("");
	const [adminKey, setAdminKey] = useState("");
	const ready = name.trim() !== "" && baseUrl.trim() !== "" && apiKey.trim() !== "";
	const add = async () => {
		if (!ready || action.pending) return;
		const done = await action.run((ctx) =>
			admin.add(
				{
					name: name.trim(),
					baseUrl: baseUrl.trim(),
					apiKey: apiKey.trim(),
					...(adminKey.trim() === "" ? {} : { adminKey: adminKey.trim() }),
				},
				ctx,
			),
		);
		if (done.kind === "done") {
			setName("");
			setBaseUrl("");
			setApiKey("");
			setAdminKey("");
			onAdded(done.value);
		}
	};
	return (
		<Form aria-label={t("addTitle")} onFormSubmit={() => void add()}>
			<Stack align="stretch" gap="xSmall" className={styles.addCard}>
				<div className={styles.addHead}>
					<span className={styles.addMark} aria-hidden="true">
						+
					</span>
					<div>
						<span className={styles.eyebrow}>{t("newConnection")}</span>
						<h3 className={styles.sectionTitle}>{t("addTitle")}</h3>
					</div>
				</div>
				<div className={styles.fieldsGrid} data-litellm-add-fields="">
					<AddField label={t("name")} onChange={setName} placeholder={t("namePlaceholder")} value={name} />
					<AddField
						label={t("baseUrl")}
						onChange={setBaseUrl}
						placeholder={t("baseUrlPlaceholder")}
						value={baseUrl}
					/>
					<AddField
						label={t("apiKey")}
						onChange={setApiKey}
						placeholder={t("apiKeyPlaceholder")}
						secret
						value={apiKey}
					/>
					<AddField
						description={t("adminKeyDescription")}
						label={t("adminKey")}
						onChange={setAdminKey}
						placeholder={t("apiKeyPlaceholder")}
						secret
						value={adminKey}
					/>
				</div>
				<Stack align="end" gap="small">
					<Button type="submit" disabled={!ready} pending={action.pending}>
						{t("add")}
					</Button>
				</Stack>
				<ErrorLine text={action.error} />
			</Stack>
		</Form>
	);
}

/** A compact, explicitly labelled field for the add-gateway form. */
function AddField({
	label,
	description,
	value,
	onChange,
	placeholder,
	secret = false,
}: {
	readonly label: string;
	readonly description?: string;
	readonly value: string;
	readonly onChange: (value: string) => void;
	readonly placeholder?: string;
	readonly secret?: boolean;
}) {
	return (
		<label className={styles.addField}>
			<span className={styles.addFieldLabel}>{label}</span>
			{description ? <span className={styles.addFieldDescription}>{description}</span> : null}
			<input
				autoComplete="off"
				className={styles.addInput}
				onChange={(event) => onChange(event.currentTarget.value)}
				placeholder={placeholder}
				type={secret ? "password" : "text"}
				value={value}
			/>
		</label>
	);
}

/** One gateway's page: its address and keys, refresh, usage, its models and their overrides, and Remove. */
function GatewayPanel({
	admin,
	provider,
	onBack,
	onRemoved,
}: {
	readonly admin: AdminAccess;
	readonly provider: ThingId;
	readonly onBack: () => void;
	readonly onRemoved: (list: GatewayList) => void;
}) {
	const { t } = useMessages(messages);
	const reading = useAction();
	const [detail, setDetail] = useState<GatewayDetail>();
	useEffect(() => {
		let current = true;
		void reading
			.overlap((ctx) => admin.detail({ provider }, ctx))
			.then((answer) => {
				if (current && answer.kind === "done") setDetail(answer.value);
			});
		return () => {
			current = false;
		};
	}, [admin, provider, reading.overlap]);
	if (detail === undefined) {
		return reading.error !== undefined ? <ErrorLine text={reading.error} /> : <RowNote>{t("loading")}</RowNote>;
	}
	return (
		<Stack align="stretch" gap="small" className={styles.sheet} data-litellm-gateway="">
			<div className={styles.panelHead}>
				<Button hierarchy="secondary" onClick={onBack}>
					{t("back")}
				</Button>
				<h2 className={styles.panelName}>{detail.name}</h2>
			</div>
			<GatewayFields admin={admin} detail={detail} onDetail={setDetail} />
			{detail.problem !== "" ? <ErrorLine text={t("problem", detail.problem)} /> : null}
			<UsageLine admin={admin} detail={detail} />
			<ModelsList admin={admin} detail={detail} onDetail={setDetail} />
			<div className={styles.dangerZone}>
				<Button
					hierarchy="secondary"
					onClick={async () => {
						if (reading.pending) return;
						const done = await reading.run((ctx) => admin.remove({ provider }, ctx));
						if (done.kind === "done") {
							onRemoved(done.value);
							onBack();
						}
					}}
					pending={reading.pending}
				>
					{t("removeGateway")}
				</Button>
			</div>
			<ErrorLine text={reading.error} />
		</Stack>
	);
}

/** The gateway's address and keys: a Save form, and Refresh models. */
function GatewayFields({
	admin,
	detail,
	onDetail,
}: {
	readonly admin: AdminAccess;
	readonly detail: GatewayDetail;
	readonly onDetail: (detail: GatewayDetail) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const refreshing = useAction();
	const [baseUrl, setBaseUrl] = useState(detail.baseUrl);
	const [apiKey, setApiKey] = useState("");
	const [adminKey, setAdminKey] = useState("");
	const changed = baseUrl.trim() !== detail.baseUrl || apiKey.trim() !== "" || adminKey.trim() !== "";
	const save = async () => {
		if (!changed || action.pending) return;
		const done = await action.run((ctx) =>
			admin.configure(
				{
					provider: detail.provider,
					...(baseUrl.trim() === detail.baseUrl ? {} : { baseUrl: baseUrl.trim() }),
					...(apiKey.trim() === "" ? {} : { apiKey: apiKey.trim() }),
					...(adminKey.trim() === "" ? {} : { adminKey: adminKey.trim() }),
				},
				ctx,
			),
		);
		if (done.kind === "done") {
			setApiKey("");
			setAdminKey("");
			onDetail(done.value);
		}
	};
	const refresh = async () => {
		if (refreshing.pending) return;
		const done = await refreshing.run((ctx) => admin.refresh({ provider: detail.provider }, ctx));
		if (done.kind === "done") onDetail(done.value);
	};
	return (
		<Stack align="stretch" gap="xSmall" className={styles.configCard}>
			<Form aria-label={detail.name} onFormSubmit={() => void save()}>
				<Stack align="stretch" gap="xSmall">
					<InputRow
						label={t("baseUrl")}
						onChange={setBaseUrl}
						placeholder={t("baseUrlPlaceholder")}
						value={baseUrl}
					/>
					<InputRow
						description={detail.hasKey ? t("keySet") : t("keyNotSet")}
						label={t("apiKey")}
						onChange={setApiKey}
						placeholder={t("apiKeyPlaceholder")}
						secret
						value={apiKey}
					/>
					<InputRow
						description={detail.hasAdminKey ? t("keySet") : t("keyNotSet")}
						label={t("adminKey")}
						onChange={setAdminKey}
						placeholder={t("apiKeyPlaceholder")}
						secret
						value={adminKey}
					/>
					<RowNote>
						{detail.refreshedAt > 0 ? t("refreshedAt", when(detail.refreshedAt)) : t("neverRefreshed")}
					</RowNote>
					<Stack align="end" gap="small">
						<Button hierarchy="secondary" onClick={() => void refresh()} pending={refreshing.pending}>
							{t("refresh")}
						</Button>
						<Button type="submit" disabled={!changed} pending={action.pending}>
							{t("save")}
						</Button>
					</Stack>
					<ErrorLine text={action.error} />
					<ErrorLine text={refreshing.error} />
				</Stack>
			</Form>
		</Stack>
	);
}

/** The gateway key's spend and budget from its own ledger (/key/info, with the admin key). */
function UsageLine({ admin, detail }: { readonly admin: AdminAccess; readonly detail: GatewayDetail }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [answer, setAnswer] = useState<UsageAnswer>();
	useEffect(() => {
		if (!detail.hasAdminKey) return;
		let current = true;
		void action
			.overlap((ctx) => admin.usage({ provider: detail.provider }, ctx))
			.then((result) => {
				if (current && result.kind === "done") setAnswer(result.value);
			});
		return () => {
			current = false;
		};
	}, [admin, detail.provider, detail.hasAdminKey, action.overlap]);
	if (answer === undefined)
		return (
			<div className={styles.usageCard}>
				<RowNote>{t("usageTitle")}</RowNote>
			</div>
		);
	if (answer.kind === "noAdminKey")
		return (
			<div className={styles.usageCard}>
				<RowNote>{t("usageNoAdmin")}</RowNote>
			</div>
		);
	if (answer.kind === "failed")
		return (
			<div className={styles.usageCard}>
				<RowNote>{t("usageFailed", answer.why)}</RowNote>
			</div>
		);
	return (
		<div className={styles.usageCard}>
			<RowNote>
				{t("usageTitle")}:{" "}
				{t("usageSpend", money(answer.spend), answer.maxBudget === undefined ? undefined : money(answer.maxBudget))}
				{answer.budgetResetAt === undefined ? "" : ` · ${t("usageReset", answer.budgetResetAt)}`}
			</RowNote>
		</div>
	);
}

/** The gateway's models: each one's API (a click changes it), cost override and hide, and a Reset. */
function ModelsList({
	admin,
	detail,
	onDetail,
}: {
	readonly admin: AdminAccess;
	readonly detail: GatewayDetail;
	readonly onDetail: (detail: GatewayDetail) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.models}>
			<div className={styles.modelsHead}>
				<h3 className={styles.sectionTitle}>{t("modelsTitle")}</h3>
				<RowNote>{t("modelCount", detail.models.length)}</RowNote>
			</div>
			{detail.models.length === 0 ? <RowNote>{t("noModels")}</RowNote> : null}
			{detail.models.map((model) => (
				<ModelRow key={model.id} admin={admin} detail={detail} model={model} onDetail={onDetail} />
			))}
		</div>
	);
}

const NEXT_API: Record<string, string> = {
	"openai-completions": "anthropic-messages",
	"anthropic-messages": "openai-responses",
	"openai-responses": "openai-completions",
};

/** One model: its name and API, the API cycle and Hide/Show buttons, the cost editor and Reset. */
function ModelRow({
	admin,
	detail,
	model,
	onDetail,
}: {
	readonly admin: AdminAccess;
	readonly detail: GatewayDetail;
	readonly model: ModelView;
	readonly onDetail: (detail: GatewayDetail) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [editing, setEditing] = useState(false);
	const [limiting, setLimiting] = useState(false);
	const setOverride = async (override: ModelOverride | null) => {
		if (action.pending) return;
		const done = await action.run((ctx) =>
			admin.override({ provider: detail.provider, model: model.id, override }, ctx),
		);
		if (done.kind === "done") onDetail(done.value);
	};
	const patch = (change: ModelOverride) => setOverride({ ...(model.override ?? {}), ...change });
	const nextApi = NEXT_API[model.api] ?? "openai-completions";
	return (
		<div className={styles.modelCard} data-litellm-model={model.id}>
			<div className={styles.modelHead}>
				<h4 className={styles.modelName}>{model.name}</h4>
				<p className={styles.modelId}>{model.id}</p>
				<div className={styles.modelMeta}>
					<span className={styles.apiBadge}>{model.api}</span>
					<span>{t("costSummary", price(model.cost.input), price(model.cost.output))}</span>
					<span>{t("limitsSummary", tokens(model.contextWindow), tokens(model.maxTokens))}</span>
					{model.overridden ? <span className={styles.overrideBadge}>{t("overridden")}</span> : null}
					{model.hidden ? <span className={styles.hiddenBadge}>{t("hidden")}</span> : null}
				</div>
			</div>
			<div className={styles.modelActions}>
				<Button
					hierarchy="secondary"
					onClick={() => void patch({ api: nextApi as ModelView["api"] })}
					pending={action.pending}
				>
					{model.api} → {nextApi}
				</Button>
				<Button
					hierarchy="secondary"
					onClick={() => void patch({ hidden: !model.hidden })}
					pending={action.pending}
				>
					{model.hidden ? t("show") : t("hide")}
				</Button>
				<Button hierarchy="secondary" onClick={() => setEditing((now) => !now)}>
					{t("editCost")}
				</Button>
				<Button hierarchy="secondary" onClick={() => setLimiting((now) => !now)}>
					{t("editLimits")}
				</Button>
				{model.overridden ? (
					<Button hierarchy="secondary" onClick={() => void setOverride(null)} pending={action.pending}>
						{t("reset")}
					</Button>
				) : null}
			</div>
			{editing ? (
				<div className={styles.costEditor}>
					<CostEditor
						cost={model.cost}
						onSave={(cost) => {
							setEditing(false);
							void patch({ cost });
						}}
					/>
				</div>
			) : null}
			{limiting ? (
				<div className={styles.costEditor}>
					<LimitsEditor
						name={model.name}
						contextWindow={model.contextWindow}
						maxTokens={model.maxTokens}
						onSave={(limits) => {
							setLimiting(false);
							void patch(limits);
						}}
					/>
				</div>
			) : null}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** A model's name, context window and max output, each optional in what is sent: Save sends all three as overrides. */
function LimitsEditor({
	name,
	contextWindow,
	maxTokens,
	onSave,
}: {
	readonly name: string;
	readonly contextWindow: number;
	readonly maxTokens: number;
	readonly onSave: (limits: { name: string; contextWindow: number; maxTokens: number }) => void;
}) {
	const { t } = useMessages(messages);
	const [nameText, setName] = useState(name);
	const [context, setContext] = useState(String(contextWindow));
	const [output, setOutput] = useState(String(maxTokens));
	const numbers = [context, output].map((text) => Number(text));
	const valid =
		nameText.trim() !== "" && numbers.every((value) => Number.isInteger(value) && value > 0 && value <= 100_000_000);
	return (
		<Form
			aria-label={t("limitsTitle")}
			onFormSubmit={() => {
				if (valid) onSave({ name: nameText.trim(), contextWindow: numbers[0]!, maxTokens: numbers[1]! });
			}}
		>
			<Stack align="stretch" gap="xSmall">
				<h4 className={styles.sectionTitle}>{t("limitsTitle")}</h4>
				<InputRow label={t("limitsName")} onChange={setName} value={nameText} />
				<InputRow label={t("limitsContext")} onChange={setContext} value={context} />
				<InputRow label={t("limitsOutput")} onChange={setOutput} value={output} />
				{valid ? null : <RowNote>{t("limitsInvalid")}</RowNote>}
				<Stack align="end" gap="small">
					<Button type="submit" disabled={!valid}>
						{t("save")}
					</Button>
				</Stack>
			</Stack>
		</Form>
	);
}

/** Four price fields (per million tokens) and Save, to override a model's cost. */
function CostEditor({
	cost,
	onSave,
}: {
	readonly cost: {
		readonly input: number;
		readonly output: number;
		readonly cacheRead: number;
		readonly cacheWrite: number;
	};
	readonly onSave: (cost: { input: number; output: number; cacheRead: number; cacheWrite: number }) => void;
}) {
	const { t } = useMessages(messages);
	const [input, setInput] = useState(String(cost.input));
	const [output, setOutput] = useState(String(cost.output));
	const [cacheRead, setCacheRead] = useState(String(cost.cacheRead));
	const [cacheWrite, setCacheWrite] = useState(String(cost.cacheWrite));
	const numbers = [input, output, cacheRead, cacheWrite].map((text) => Number(text));
	const valid = numbers.every((value) => Number.isFinite(value) && value >= 0);
	return (
		<Form
			aria-label={t("costTitle")}
			onFormSubmit={() => {
				if (valid)
					onSave({ input: numbers[0]!, output: numbers[1]!, cacheRead: numbers[2]!, cacheWrite: numbers[3]! });
			}}
		>
			<Stack align="stretch" gap="xSmall">
				<h4 className={styles.sectionTitle}>{t("costTitle")}</h4>
				<InputRow label={t("costInput")} onChange={setInput} value={input} />
				<InputRow label={t("costOutput")} onChange={setOutput} value={output} />
				<InputRow label={t("costCacheRead")} onChange={setCacheRead} value={cacheRead} />
				<InputRow label={t("costCacheWrite")} onChange={setCacheWrite} value={cacheWrite} />
				<Stack align="end" gap="small">
					<Button type="submit" disabled={!valid}>
						{t("save")}
					</Button>
				</Stack>
			</Stack>
		</Form>
	);
}
