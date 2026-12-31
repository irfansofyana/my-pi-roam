// The "This Pi → LiteLLM gateways" row and its sheet: the gateways the plugin made, adding one, and for each its
// address and keys, refreshing its models, the key's usage from the gateway's ledger, and its models (`models.tsx`). Keys typed go only to the server's GatewayAdmin, which encrypts them into Pi's vault; none is ever shown back.

import { Button, Form } from "@earendil-works/elanor-react";
import type { Context, ThingId } from "@earendil-works/pi-roam/v1";
import type { PromptCache, PromptCacheChange, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import {
	ActionRow,
	ChevronLeftIcon,
	ConfirmSheet,
	DeleteIcon,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	InputRow,
	KeyIcon,
	RefreshIcon,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	useAction,
	useHeld,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { PromptCacheSettings } from "@earendil-works/pi-roam/v1/web/providers";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ModelOverride } from "./contract.ts";
import styles from "./litellm-settings.module.css";
import { messages } from "./messages.ts";
import { ModelsList } from "./models.tsx";
import { GatewayAdmin, type GatewayDetail, type GatewayList, type UsageAnswer } from "./own.ts";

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
	readonly setPromptCache: (
		args: { readonly provider: ThingId; readonly change: PromptCacheChange },
		context: Context,
	) => Promise<PromptCache>;
	readonly usage: (args: { readonly provider: ThingId }, context: Context) => Promise<UsageAnswer>;
};

/** A number as money: two decimals for dollars, up to six for small amounts. */
function money(value: number): string {
	return `$${Math.abs(value) >= 0.01 ? value.toFixed(2) : value.toFixed(6).replace(/0+$/, "")}`;
}

/** A time (epoch ms) as a short local date and time. */
function when(at: number): string {
	return new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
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
	const [asking, setAsking] = useState(false);
	const removed = useRef<GatewayList | undefined>(undefined);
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
			{detail.problem !== "" ? <ErrorLine text={t("problem", detail.problem)} /> : null}
			<Connection admin={admin} detail={detail} onDetail={setDetail} />
			{detail.hasAdminKey ? (
				<>
					<RowHeading>{t("usageTitle")}</RowHeading>
					<Usage admin={admin} detail={detail} />
				</>
			) : null}
			<PromptCacheSettings
				promptCache={detail.promptCache}
				provider={provider as unknown as ProviderId}
				set={async (change, ctx) => {
					const promptCache = await admin.setPromptCache({ provider, change }, ctx);
					setDetail((now) => (now === undefined ? now : { ...now, promptCache }));
					return promptCache;
				}}
			/>
			<ModelsHead admin={admin} detail={detail} onDetail={setDetail} />
			<ModelsList
				models={detail.models}
				onSave={async (model, override, ctx) => setDetail(await admin.override({ provider, model, override }, ctx))}
			/>
			<div className={styles.gap} />
			<RowList>
				<ActionRow
					danger
					data={{ "data-litellm-remove": "" }}
					Icon={DeleteIcon}
					label={t("removeGateway")}
					onChoose={() => setAsking(true)}
				/>
			</RowList>
			{asking ? (
				<ConfirmSheet
					act={t("remove")}
					data={{ "data-litellm-confirm": "" }}
					onClose={() => {
						setAsking(false);
						if (removed.current === undefined) return;
						onRemoved(removed.current);
						onBack();
					}}
					onConfirm={async (ctx) => {
						removed.current = await admin.remove({ provider }, ctx);
					}}
					text={t("removeText")}
					title={t("removeTitle", detail.name)}
				/>
			) : null}
		</div>
	);
}

/** The gateway's address and keys, folded to one line once it answers: they are set once, its models often. */
function Connection({
	admin,
	detail,
	onDetail,
}: {
	readonly admin: AdminAccess;
	readonly detail: GatewayDetail;
	readonly onDetail: (detail: GatewayDetail) => void;
}) {
	const { t } = useMessages(messages);
	const id = useId();
	const [open, setOpen] = useState(!detail.hasKey || detail.problem !== "" || detail.models.length === 0);
	return (
		<section className={styles.connection}>
			<button
				aria-controls={open ? id : undefined}
				aria-expanded={open}
				className={styles.modelOpen}
				data-litellm-connection=""
				onClick={() => setOpen((now) => !now)}
				type="button"
			>
				<span className={styles.modelText}>
					<span className={styles.modelName}>{t("connection")}</span>
					<span className={styles.modelMeta}>
						{detail.baseUrl || t("keyNotSet")} · {detail.hasKey ? t("keySaved") : t("keyMissing")}
					</span>
				</span>
				<span className={styles.chevron}>{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}</span>
			</button>
			{open ? (
				<div id={id}>
					<GatewayFields admin={admin} detail={detail} onDetail={onDetail} />
				</div>
			) : null}
		</section>
	);
}

/** Above the models: how many, when they were read, and Refresh models. */
function ModelsHead({
	admin,
	detail,
	onDetail,
}: {
	readonly admin: AdminAccess;
	readonly detail: GatewayDetail;
	readonly onDetail: (detail: GatewayDetail) => void;
}) {
	const { t } = useMessages(messages);
	const refreshing = useAction();
	const refresh = async () => {
		if (refreshing.pending) return;
		const done = await refreshing.run((ctx) => admin.refresh({ provider: detail.provider }, ctx));
		if (done.kind === "done") onDetail(done.value);
	};
	return (
		<>
			<RowHeading>
				{detail.models.length === 0 ? t("modelsTitle") : t("modelCount", detail.models.length)}
			</RowHeading>
			<div className={styles.modelsHead}>
				<span className={styles.refreshed}>
					{detail.refreshedAt > 0 ? t("refreshedAt", when(detail.refreshedAt)) : t("neverRefreshed")}
				</span>
				<Button
					density="compact"
					hierarchy="secondary"
					iconStart={<RefreshIcon />}
					onClick={() => void refresh()}
					pending={refreshing.pending}
				>
					{t("refresh")}
				</Button>
			</div>
			<ErrorLine text={refreshing.error} />
		</>
	);
}

/** The gateway's address and keys: a Save form. */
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
					description={detail.hasAdminKey ? t("keySet") : t("adminKeyDescription")}
					label={t("adminKey")}
					onChange={setAdminKey}
					placeholder={t("apiKeyPlaceholder")}
					secret
					value={adminKey}
				/>
			</RowList>
			<div className={styles.actions}>
				<Button type="submit" disabled={!changed} pending={action.pending}>
					{t("save")}
				</Button>
			</div>
			<ErrorLine text={action.error} />
		</Form>
	);
}

/** The gateway key's spend and budget from its own ledger (/key/info, with the admin key). */
function Usage({ admin, detail }: { readonly admin: AdminAccess; readonly detail: GatewayDetail }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [answer, setAnswer] = useState<UsageAnswer>();
	useEffect(() => {
		let current = true;
		void action
			.overlap((ctx) => admin.usage({ provider: detail.provider }, ctx))
			.then((result) => {
				if (current && result.kind === "done") setAnswer(result.value);
			});
		return () => {
			current = false;
		};
	}, [admin, detail.provider, action.overlap]);
	if (answer?.kind === "noAdminKey") return <RowNote>{t("usageNoAdmin")}</RowNote>;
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
