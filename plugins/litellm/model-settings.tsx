// One model's settings, in its opened row: the API and the switches, which apply as they are turned, and what is typed,
// which waits for Save. What only few models need is folded under Advanced.

import { Button, Form, TextArea } from "@earendil-works/elanor-react";
import type { Context, JsonValue } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	InputRow,
	PickRow,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import { LITELLM_APIS, type LitellmApi, type ModelOverride } from "./contract.ts";
import { goodCompat, goodFields, goodHeaders, THINKING_LEVELS } from "./gateway.ts";
import styles from "./litellm-settings.module.css";
import { messages } from "./messages.ts";
import { API_NAMES } from "./model-filter.ts";
import type { ModelView } from "./own.ts";

/** The settings typed as JSON, each with what may stand in it. */
const JSON_FIELDS = { fields: goodFields, headers: goodHeaders, compat: goodCompat } as const;
type JsonField = keyof typeof JSON_FIELDS;
/** What a model's settings take as text. */
const FIELDS = [
	"name",
	"contextWindow",
	"maxTokens",
	"input",
	"output",
	"cacheRead",
	"cacheWrite",
	"fields",
	"headers",
	"compat",
] as const;
type Field = (typeof FIELDS)[number];
/** What was typed on a model and not saved yet, by field. */
export type Draft = Partial<Record<Field, string>>;

/** Writes one model's overrides (null: none), and shows what the gateway has then. */
export type SaveOverride = (model: string, override: ModelOverride | null, ctx: Context) => Promise<void>;

/** A price per million tokens, short. */
export function price(value: number): string {
	return `$${Number(value.toFixed(4))}`;
}

/** A token count, short: 200000 -> 200k, 8192 -> 8.2k. */
export function tokens(value: number): string {
	if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(2))}M`;
	if (value >= 1_000) return `${Number((value / 1_000).toFixed(1))}k`;
	return String(value);
}

const isJson = (field: Field): field is JsonField => field in JSON_FIELDS;

/** A JSON setting as its text: nothing for none. */
const jsonText = (value: object | undefined) => (value === undefined ? "" : JSON.stringify(value, null, 2));

/** What each field holds now, as its text. */
function saved(model: ModelView): Record<Field, string> {
	const { name, contextWindow, maxTokens, cost, override } = model;
	return {
		name,
		contextWindow: String(contextWindow),
		maxTokens: String(maxTokens),
		input: String(cost.input),
		output: String(cost.output),
		cacheRead: String(cost.cacheRead),
		cacheWrite: String(cost.cacheWrite),
		fields: jsonText(override?.fields),
		headers: jsonText(override?.headers),
		compat: jsonText(override?.compat),
	};
}

/** The fields of `draft` that say something else than the model does. */
export function changedIn(model: ModelView, draft: Draft): readonly Field[] {
	const now = saved(model);
	return FIELDS.filter((field) => draft[field] !== undefined && draft[field].trim() !== now[field]);
}

/** `text` as a JSON object; `undefined` when it is none. */
function objectOf(text: string): Record<string, JsonValue> | undefined {
	try {
		const value: unknown = JSON.parse(text);
		return typeof value === "object" && value !== null && !Array.isArray(value)
			? (value as Record<string, JsonValue>)
			: undefined;
	} catch {
		return undefined;
	}
}

/** Whether `text` may stand in `field`. */
function fits(field: Field, text: string): boolean {
	if (isJson(field)) {
		if (text.trim() === "") return true;
		const value = objectOf(text);
		return value !== undefined && JSON_FIELDS[field](value);
	}
	if (text.trim() === "") return false;
	if (field === "name") return true;
	const value = Number(text);
	if (field === "contextWindow" || field === "maxTokens") {
		return Number.isInteger(value) && value > 0 && value <= 100_000_000;
	}
	return Number.isFinite(value) && value >= 0;
}

/** An ISO day as people read it here; as it came where it is none. */
function day(at: string): string {
	const date = new Date(`${at}T12:00:00`);
	return Number.isNaN(date.getTime()) ? at : date.toLocaleDateString(undefined, { dateStyle: "medium" });
}

/** An open model's settings: its API and switches, then its name, limits and prices, Advanced, and Save and Reset. */
export function ModelSettings({
	model,
	draft,
	onDraft,
	onSave,
}: {
	readonly model: ModelView;
	readonly draft: Draft;
	readonly onDraft: (draft: Draft) => void;
	readonly onSave: SaveOverride;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const write = async (override: ModelOverride | null): Promise<boolean> => {
		if (action.pending) return false;
		return (await action.run((ctx) => onSave(model.id, override, ctx))).kind === "done";
	};
	/** Changes what is given; `undefined` gives a setting back to the gateway. */
	const patch = (change: { readonly [K in keyof ModelOverride]?: ModelOverride[K] | undefined }) => {
		const next = Object.fromEntries(
			Object.entries({ ...model.override, ...change }).filter(([, value]) => value !== undefined),
		) as ModelOverride;
		return write(Object.keys(next).length === 0 ? null : next);
	};
	const texts = { ...saved(model), ...draft };
	const changed = changedIn(model, draft);
	const wrong = changed.filter((field) => !fits(field, texts[field]));
	const save = async () => {
		if (changed.length === 0 || wrong.length > 0) return;
		const has = (field: Field) => changed.includes(field);
		const json = (field: JsonField) => (has(field) ? { [field]: objectOf(texts[field]) } : {});
		// Only what was changed becomes the person's own: the rest still follows the gateway at its next refresh.
		const done = await patch({
			...(has("name") ? { name: texts.name.trim() } : {}),
			...(has("contextWindow") ? { contextWindow: Number(texts.contextWindow) } : {}),
			...(has("maxTokens") ? { maxTokens: Number(texts.maxTokens) } : {}),
			...(has("input") || has("output") || has("cacheRead") || has("cacheWrite")
				? {
						cost: {
							input: Number(texts.input),
							output: Number(texts.output),
							cacheRead: Number(texts.cacheRead),
							cacheWrite: Number(texts.cacheWrite),
						},
					}
				: {}),
			...json("fields"),
			...json("headers"),
			...json("compat"),
		});
		if (done) onDraft({});
	};
	const type = (name: Field) => (text: string) => onDraft({ ...draft, [name]: text });
	const field = (name: Field, label: string) => (
		<InputRow data={{ "data-litellm-field": name }} label={label} onChange={type(name)} value={texts[name]} />
	);
	const anthropic = model.api === "anthropic-messages";
	const apiNote =
		model.api === "openai-completions" && model.responses
			? t("apiResponsesToo")
			: model.api === model.inferred
				? t("apiPicked")
				: undefined;
	return (
		<>
			{model.tools ? null : <RowNote>{t("noToolsNote")}</RowNote>}
			{model.retires === "" ? null : <RowNote>{t("retires", day(model.retires))}</RowNote>}
			<RowList>
				<PickRow
					data={{ "data-litellm-api": "" }}
					description={apiNote}
					label={t("api")}
					onPick={(api: LitellmApi) => void patch({ api })}
					options={LITELLM_APIS.map((value) => ({ value, label: API_NAMES[value] }))}
					pending={action.pending}
					presentation="dropdown"
					value={model.api}
				/>
				<SwitchRow
					checked={model.images}
					data={{ "data-litellm-images": "" }}
					description={t("imagesDescription")}
					disabled={action.pending}
					label={t("images")}
					onChange={(images) => void patch({ images })}
				/>
				<SwitchRow
					checked={model.reasoning}
					data={{ "data-litellm-thinking": "" }}
					description={t("thinkingDescription")}
					disabled={action.pending}
					label={t("groupThinking")}
					onChange={(reasoning) => void patch({ reasoning })}
				/>
			</RowList>
			{model.reasoning ? (
				<Levels
					disabled={action.pending}
					levels={model.levels}
					onChange={(levels) => void patch({ levels: [...levels] })}
				/>
			) : null}
			<RowList>
				<SwitchRow
					checked={!model.hidden}
					data={{ "data-litellm-visible": "" }}
					disabled={action.pending}
					label={t("visible")}
					onChange={(visible) => void patch({ hidden: !visible })}
				/>
			</RowList>
			<Form aria-label={t("modelSettings", model.name)} onFormSubmit={() => void save()}>
				<h4 className={styles.editorTitle}>{t("limitsTitle")}</h4>
				<RowList>
					{field("name", t("limitsName"))}
					{field("contextWindow", t("limitsContext"))}
					{field("maxTokens", t("limitsOutput"))}
				</RowList>
				<h4 className={styles.editorTitle}>{t("costTitle")}</h4>
				<RowList>
					{field("input", t("costInput"))}
					{field("output", t("costOutput"))}
					{field("cacheRead", t("costCacheRead"))}
					{field("cacheWrite", t("costCacheWrite"))}
				</RowList>
				{model.costTiers.map((tier) => (
					<RowNote key={tier.inputTokensAbove}>
						{t("costTier", tokens(tier.inputTokensAbove), price(tier.input), price(tier.output))}
					</RowNote>
				))}
				{wrong.some((each) => !isJson(each)) ? <RowNote>{t("fieldsInvalid")}</RowNote> : null}
				<Advanced count={(["fields", "headers", "compat"] as const).filter((each) => texts[each] !== "").length}>
					{anthropic && model.reasoning ? (
						<RowList>
							<SwitchRow
								checked={model.adaptiveThinking}
								data={{ "data-litellm-adaptive": "" }}
								description={t("adaptiveDescription")}
								disabled={action.pending}
								label={t("adaptive")}
								onChange={(adaptiveThinking) => void patch({ adaptiveThinking })}
							/>
						</RowList>
					) : null}
					{anthropic && texts.fields === "" ? null : (
						<JsonArea
							hint={anthropic ? t("fieldsAnthropic") : t("fieldsHint")}
							label={t("fields")}
							name="fields"
							onChange={type("fields")}
							placeholder={'{ "temperature": 0.7 }'}
							value={texts.fields}
							wrong={wrong.includes("fields") ? t("fieldsWrong") : undefined}
						/>
					)}
					<JsonArea
						hint={t("headersHint")}
						label={t("headers")}
						name="headers"
						onChange={type("headers")}
						placeholder={'{ "x-litellm-tags": "pi" }'}
						value={texts.headers}
						wrong={wrong.includes("headers") ? t("headersWrong") : undefined}
					/>
					<JsonArea
						hint={t("compatHint")}
						label={t("compat")}
						name="compat"
						onChange={type("compat")}
						placeholder={anthropic ? '{ "supportsStrictTools": true }' : '{ "supportsStrictMode": true }'}
						value={texts.compat}
						wrong={wrong.includes("compat") ? t("compatWrong") : undefined}
					/>
				</Advanced>
				<div className={styles.actions}>
					{model.overridden ? (
						<Button
							data-litellm-reset=""
							hierarchy="tertiary"
							onClick={() => void write(null).then((done) => done && onDraft({}))}
							pending={action.pending}
							type="button"
						>
							{t("reset")}
						</Button>
					) : null}
					{changed.length === 0 ? null : (
						<Button hierarchy="secondary" onClick={() => onDraft({})} type="button">
							{t("discard")}
						</Button>
					)}
					<Button
						data-litellm-save=""
						disabled={changed.length === 0 || wrong.length > 0}
						pending={action.pending}
						type="submit"
					>
						{t("save")}
					</Button>
				</div>
			</Form>
			<ErrorLine text={action.error} />
		</>
	);
}

/** The thinking levels a model is offered at, each turned on or off; one besides Off always stays. */
function Levels({
	levels,
	disabled,
	onChange,
}: {
	readonly levels: readonly string[];
	readonly disabled: boolean;
	readonly onChange: (levels: readonly string[]) => void;
}) {
	const { t } = useMessages(messages);
	const names: Readonly<Record<string, string>> = {
		off: t("levelOff"),
		minimal: t("levelMinimal"),
		low: t("levelLow"),
		medium: t("levelMedium"),
		high: t("levelHigh"),
		xhigh: t("levelXhigh"),
		max: t("levelMax"),
	};
	const thinking = levels.filter((level) => level !== "off");
	return (
		<fieldset className={styles.levels} data-litellm-levels="" disabled={disabled}>
			<legend className={styles.levelsTitle}>{t("levels")}</legend>
			{THINKING_LEVELS.map((level) => {
				const on = levels.includes(level);
				return (
					<button
						aria-pressed={on}
						className={styles.level}
						data-litellm-level={level}
						disabled={on && thinking.length === 1 && level === thinking[0]}
						key={level}
						onClick={() => onChange(THINKING_LEVELS.filter((each) => levels.includes(each) !== (each === level)))}
						type="button"
					>
						{names[level]}
					</button>
				);
			})}
		</fieldset>
	);
}

/** What few models need, folded away; open from the start when something is set there (`count`). */
function Advanced({ count, children }: { readonly count: number; readonly children: React.ReactNode }) {
	const { t } = useMessages(messages);
	const id = useId();
	const [open, setOpen] = useState(count > 0);
	return (
		<div className={styles.advanced}>
			<button
				aria-controls={open ? id : undefined}
				aria-expanded={open}
				className={styles.modelOpen}
				data-litellm-advanced=""
				onClick={() => setOpen((now) => !now)}
				type="button"
			>
				<span className={styles.modelText}>
					<span className={styles.modelName}>{t("advanced")}</span>
				</span>
				<span className={styles.chevron}>{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}</span>
			</button>
			{open ? <div id={id}>{children}</div> : null}
		</div>
	);
}

/** A setting typed as a JSON object, with what it is for and what is wrong with it. */
function JsonArea({
	name,
	label,
	hint,
	wrong,
	placeholder,
	value,
	onChange,
}: {
	readonly name: JsonField;
	readonly label: string;
	readonly hint: string;
	readonly wrong: string | undefined;
	readonly placeholder: string;
	readonly value: string;
	readonly onChange: (text: string) => void;
}) {
	const id = useId();
	return (
		<div className={styles.json}>
			<label className={styles.modelName} htmlFor={id}>
				{label}
			</label>
			<span className={styles.modelMeta} id={`${id}-hint`}>
				{hint}
			</span>
			<TextArea
				aria-describedby={`${id}-hint`}
				aria-invalid={wrong !== undefined}
				data-litellm-field={name}
				id={id}
				monospace
				onValueChange={onChange}
				placeholder={placeholder}
				rows={3}
				spellCheck={false}
				value={value}
			/>
			<ErrorLine text={wrong} />
		</div>
	);
}
