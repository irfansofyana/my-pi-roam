// The "This Pi → LiteLLM gateways" row and its sheet: the gateways the plugin made, adding one, and for each its
// address and keys, refreshing its models, per-model API and cost overrides, and the key's usage from the gateway's
// ledger. Keys typed go only to the server's GatewayAdmin, which encrypts them into Pi's vault; none is ever shown back.

import { Button, Form } from "@earendil-works/elanor-react";
import type { Context, ThingId } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	ChevronLeftIcon,
	DeleteIcon,
	ErrorLine,
	InputRow,
	KeyIcon,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	useAction,
	useHeld,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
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

/** The gateway's own time (ISO) as a short local date; as it came where it is none. */
function day(at: string): string {
	const date = new Date(at);
	return Number.isNaN(date.getTime()) ? at : date.toLocaleDateString();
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
	// Read again after a gateway was added or changed on its page, so the list never shows what it was before.
	const { overlap } = reading;
	const readList = useCallback(async () => {
		const answer = await overlap((ctx) => admin.list({}, ctx));
		if (answer.kind !== "done") return;
		setList(answer.value);
		onList(answer.value);
	}, [admin, overlap, onList]);
	useEffect(() => void readList(), [readList]);
	const update = (next: GatewayList) => {
		setList(next);
		onList(next);
	};
	if (reading.error !== undefined && list === undefined) return <ErrorLine text={reading.error} />;
	if (list === undefined) return <RowNote>{t("loading")}</RowNote>;
	if (chosen !== undefined) {
		const back = () => {
			setChosen(undefined);
			void readList();
		};
		return <GatewayPanel admin={admin} provider={chosen} onBack={back} onRemoved={update} />;
	}
	return (
		<div data-litellm-gateways-sheet="">
			<RowNote>{t("note")}</RowNote>
			{list.gateways.length === 0 ? null : (
				<>
					<RowHeading>{t("configuredGateways")}</RowHeading>
					<RowList>
						{list.gateways.map((gateway) => (
							<ValueRow
								data={{ "data-litellm-gateway-open": gateway.provider }}
								description={gateway.baseUrl || t("keyNotSet")}
								key={gateway.provider}
								label={gateway.name}
								onChoose={() => setChosen(gateway.provider)}
								value={t("modelCount", gateway.modelCount)}
							/>
						))}
					</RowList>
				</>
			)}
			<RowHeading>{t("addTitle")}</RowHeading>
			<AddForm
				admin={admin}
				onAdded={(detail) => {
					setChosen(detail.provider);
					void readList();
				}}
			/>
		</div>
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
		<Form aria-label={t("addTitle")} data-litellm-form="" onFormSubmit={() => void add()}>
			<RowList data={{ "data-litellm-add-fields": "" }}>
				<InputRow label={t("name")} onChange={setName} placeholder={t("namePlaceholder")} value={name} />
				<InputRow
					label={t("baseUrl")}
					onChange={setBaseUrl}
					placeholder={t("baseUrlPlaceholder")}
					value={baseUrl}
				/>
				<InputRow
					label={t("apiKey")}
					onChange={setApiKey}
					placeholder={t("apiKeyPlaceholder")}
					secret
					value={apiKey}
				/>
				<InputRow
					description={t("adminKeyDescription")}
					label={t("adminKey")}
					onChange={setAdminKey}
					placeholder={t("apiKeyPlaceholder")}
					secret
					value={adminKey}
				/>
			</RowList>
			<div className={styles.actions}>
				<Button type="submit" disabled={!ready} pending={action.pending}>
					{t("add")}
				</Button>
			</div>
			<ErrorLine text={action.error} />
		</Form>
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
		<div data-litellm-gateway="">
			<div className={styles.panelHead}>
				<Button density="compact" hierarchy="tertiary" iconStart={<ChevronLeftIcon />} onClick={onBack}>
					{t("back")}
				</Button>
				<h2 className={styles.panelName}>{detail.name}</h2>
			</div>
			<GatewayFields admin={admin} detail={detail} onDetail={setDetail} />
			{detail.problem !== "" ? <ErrorLine text={t("problem", detail.problem)} /> : null}
			<RowHeading>{t("usageTitle")}</RowHeading>
			<Usage admin={admin} detail={detail} />
			<ModelsList admin={admin} detail={detail} onDetail={setDetail} />
			<div className={styles.gap} />
			<RowList>
				<ActionRow
					danger
					disabled={reading.pending}
					Icon={DeleteIcon}
					label={t("removeGateway")}
					onChoose={async () => {
						if (reading.pending) return;
						const done = await reading.run((ctx) => admin.remove({ provider }, ctx));
						if (done.kind === "done") {
							onRemoved(done.value);
							onBack();
						}
					}}
				/>
			</RowList>
			<ErrorLine text={reading.error} />
		</div>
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
		<Form aria-label={detail.name} data-litellm-form="" onFormSubmit={() => void save()}>
			<RowList>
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
			</RowList>
			<div className={styles.actions}>
				<span className={styles.refreshed}>
					{detail.refreshedAt > 0 ? t("refreshedAt", when(detail.refreshedAt)) : t("neverRefreshed")}
				</span>
				<Button hierarchy="secondary" onClick={() => void refresh()} pending={refreshing.pending}>
					{t("refresh")}
				</Button>
				<Button type="submit" disabled={!changed} pending={action.pending}>
					{t("save")}
				</Button>
			</div>
			<ErrorLine text={action.error} />
			<ErrorLine text={refreshing.error} />
		</Form>
	);
}

/** The gateway key's spend and budget from its own ledger (/key/info, with the admin key). */
function Usage({ admin, detail }: { readonly admin: AdminAccess; readonly detail: GatewayDetail }) {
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
	if (!detail.hasAdminKey || answer?.kind === "noAdminKey") return <RowNote>{t("usageNoAdmin")}</RowNote>;
	if (action.error !== undefined) return <ErrorLine text={action.error} />;
	if (answer === undefined) return <RowNote>{t("loading")}</RowNote>;
	if (answer.kind === "failed") return <RowNote>{t("usageFailed", answer.why)}</RowNote>;
	const budget = answer.maxBudget === undefined ? undefined : money(answer.maxBudget);
	return (
		<RowList>
			<ValueRow
				data={{ "data-litellm-usage": "" }}
				description={answer.budgetResetAt === undefined ? undefined : t("usageReset", day(answer.budgetResetAt))}
				label={t("usageSpend", money(answer.spend), budget)}
			/>
		</RowList>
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
		<>
			<RowHeading>
				{detail.models.length === 0 ? t("modelsTitle") : t("modelCount", detail.models.length)}
			</RowHeading>
			{detail.models.length === 0 ? (
				<RowNote>{t("noModels")}</RowNote>
			) : (
				<RowList>
					{detail.models.map((model) => (
						<ModelRow key={model.id} admin={admin} detail={detail} model={model} onDetail={onDetail} />
					))}
				</RowList>
			)}
		</>
	);
}

const NEXT_API: Record<string, string> = {
	"openai-completions": "anthropic-messages",
	"anthropic-messages": "openai-responses",
	"openai-responses": "openai-completions",
};

/** One model: its name and API, the API cycle, thinking and Hide/Show buttons, the cost editor and Reset. */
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
		<li className={styles.model} data-litellm-model={model.id}>
			<div className={styles.modelHead}>
				<h4 className={styles.modelName}>{model.name}</h4>
				{model.overridden ? <span className={styles.badge}>{t("overridden")}</span> : null}
				{model.hidden ? <span className={styles.badge}>{t("hidden")}</span> : null}
			</div>
			{model.name === model.id ? null : <p className={styles.modelId}>{model.id}</p>}
			<p className={styles.modelMeta}>
				{model.api} · {t("costSummary", price(model.cost.input), price(model.cost.output))}
				{" · "}
				{t("limitsSummary", tokens(model.contextWindow), tokens(model.maxTokens))}
				{model.reasoning ? ` · ${t("thinking")}` : null}
			</p>
			<div className={styles.modelActions}>
				<Button
					density="compact"
					hierarchy="tertiary"
					onClick={() => void patch({ api: nextApi as ModelView["api"] })}
					pending={action.pending}
				>
					{t("useApi", nextApi)}
				</Button>
				<Button
					density="compact"
					hierarchy="tertiary"
					onClick={() => void patch({ reasoning: !model.reasoning })}
					pending={action.pending}
				>
					{model.reasoning ? t("thinkingOff") : t("thinkingOn")}
				</Button>
				<Button
					density="compact"
					hierarchy="tertiary"
					onClick={() => void patch({ hidden: !model.hidden })}
					pending={action.pending}
				>
					{model.hidden ? t("show") : t("hide")}
				</Button>
				<Button
					density="compact"
					hierarchy="tertiary"
					aria-expanded={editing}
					onClick={() => setEditing((now) => !now)}
				>
					{t("editCost")}
				</Button>
				<Button
					density="compact"
					hierarchy="tertiary"
					aria-expanded={limiting}
					onClick={() => setLimiting((now) => !now)}
				>
					{t("editLimits")}
				</Button>
				{model.overridden ? (
					<Button
						density="compact"
						hierarchy="tertiary"
						onClick={() => void setOverride(null)}
						pending={action.pending}
					>
						{t("reset")}
					</Button>
				) : null}
			</div>
			{editing ? (
				<div className={styles.editor}>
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
				<div className={styles.editor}>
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
		</li>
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
			<h4 className={styles.editorTitle}>{t("limitsTitle")}</h4>
			<RowList>
				<InputRow label={t("limitsName")} onChange={setName} value={nameText} />
				<InputRow label={t("limitsContext")} onChange={setContext} value={context} />
				<InputRow label={t("limitsOutput")} onChange={setOutput} value={output} />
			</RowList>
			{valid ? null : <RowNote>{t("limitsInvalid")}</RowNote>}
			<div className={styles.actions}>
				<Button type="submit" disabled={!valid}>
					{t("save")}
				</Button>
			</div>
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
			<h4 className={styles.editorTitle}>{t("costTitle")}</h4>
			<RowList>
				<InputRow label={t("costInput")} onChange={setInput} value={input} />
				<InputRow label={t("costOutput")} onChange={setOutput} value={output} />
				<InputRow label={t("costCacheRead")} onChange={setCacheRead} value={cacheRead} />
				<InputRow label={t("costCacheWrite")} onChange={setCacheWrite} value={cacheWrite} />
			</RowList>
			<div className={styles.actions}>
				<Button type="submit" disabled={!valid}>
					{t("save")}
				</Button>
			</div>
		</Form>
	);
}
