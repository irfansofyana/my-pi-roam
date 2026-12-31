// The form of an agent's `ask_form`, in the asking conversation's card and in the Inbox alike. What is filled in is a
// page slot by the request (`FormDrafts`), so it is there in both and after leaving the session. Send answers the
// request; Skip declines it. Settled, it shows what was sent. By keyboard: a number picks that option of the question in
// focus, Ctrl or ⌘ with Enter sends, or goes to the first question that still needs an answer.

import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, type RequestFormProps, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useEffect, useId, useRef } from "react";
import {
	type FieldValue,
	type FormAnswer,
	type FormField,
	type FormSpec,
	missingFields,
	withRecommended,
} from "./contract.ts";
import { FormDrafts } from "./contract.web.ts";
import styles from "./genui.module.css";
import { messages } from "./messages.ts";

/** Nothing filled in yet. */
const EMPTY: FormAnswer = { values: [] };

/** The form: see the file's head. */
export function AgentForm(form: RequestFormProps<FormSpec, FormAnswer>) {
	const { input, request, canAnswer, refreshing, pending, mine, status } = form;
	const { t } = useMessages(messages);
	const noteId = useId();
	const [kept, setDraft] = usePageSlot(FormDrafts, request);
	const box = useRef<HTMLFormElement>(null);
	// Kept until it settled, however: a refused Send leaves what was filled in.
	const over = status !== "open" && !refreshing && kept !== null;
	useEffect(() => {
		if (over) setDraft(null);
	}, [over, setDraft]);
	if (!canAnswer && !refreshing) {
		if (mine !== null && mine !== undefined) return <Sent answer={mine} form={input} />;
		const line = status === "declined" ? "skipped" : status === "resolved" ? "otherAnswered" : "closed";
		return status === "open" ? null : <p className={styles.quiet}>{t(line)}</p>;
	}
	const draft = kept ?? EMPTY;
	const off = pending || refreshing;
	const set = (id: string, value: FieldValue | undefined) => {
		const others = draft.values.filter((each) => each.id !== id);
		setDraft({ ...draft, values: value === undefined ? others : [...others, { id, value }] });
	};
	const send = () => {
		const note = draft.note?.trim();
		return form.answer({ values: draft.values, ...(note ? { note } : {}) });
	};
	const suggested = withRecommended(input, draft);
	const missing = missingFields(input, draft);
	const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
		if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing) return;
		event.preventDefault();
		if (off) return;
		if (missing.length === 0) void send();
		else {
			const field = box.current?.querySelector(`[data-genui-field="${CSS.escape(missing[0]!.id)}"]`);
			field?.querySelector<HTMLElement>("input, textarea")?.focus();
		}
	};
	return (
		<form
			className={styles.form}
			data-genui-form=""
			onKeyDown={onKeyDown}
			onSubmit={(event) => {
				event.preventDefault();
				void send();
			}}
			ref={box}
		>
			{input.fields.map((field) => (
				<Field
					disabled={off}
					field={field}
					key={field.id}
					onChange={(value) => set(field.id, value)}
					value={draft.values.find(({ id }) => id === field.id)?.value}
				/>
			))}
			<div className={styles.field}>
				<label htmlFor={noteId}>
					{t("note")} <span className={styles.quiet}>{t("optional")}</span>
				</label>
				<textarea
					className={styles.input}
					data-genui-note=""
					disabled={off}
					id={noteId}
					maxLength={4_000}
					onChange={(event) => setDraft({ ...draft, note: event.target.value })}
					rows={1}
					value={draft.note ?? ""}
				/>
			</div>
			<ErrorLine text={form.failed ? t("closed") : undefined} />
			<div className={styles.actions}>
				<Button
					data-genui-send=""
					disabled={off || missing.length > 0}
					hierarchy="primary"
					pending={pending}
					title={t("sendHint")}
					type="submit"
				>
					{t("send")}
				</Button>
				<Button data-genui-skip="" disabled={off} hierarchy="tertiary" onClick={() => void form.decline()}>
					{t("skip")}
				</Button>
				{suggested === undefined ? null : (
					<Button
						data-genui-recommended=""
						disabled={off}
						hierarchy="tertiary"
						onClick={() => setDraft({ ...draft, values: suggested })}
						type="button"
					>
						{t("pickRecommended")}
					</Button>
				)}
			</div>
		</form>
	);
}

type FieldProps = {
	readonly field: FormField;
	readonly value: FieldValue | undefined;
	readonly disabled: boolean;
	onChange(value: FieldValue | undefined): void;
};

/** One field: options and yes or no as a group of radios or checkboxes, the rest as an input under its label. */
function Field({ field, value, disabled, onChange }: FieldProps) {
	const { t } = useMessages(messages);
	const id = useId();
	const label = (
		<>
			{field.label} {field.optional === true ? <span className={styles.quiet}>{t("optional")}</span> : null}
		</>
	);
	const help = field.help === undefined ? null : <span className={styles.quiet}>{field.help}</span>;
	if (field.kind === "choice" || field.kind === "choices" || field.kind === "yes_no") {
		const several = field.kind === "choices";
		const picked = Array.isArray(value) ? value : [];
		const options =
			field.kind === "yes_no"
				? [
						{ label: t("yes"), value: true, on: value === true },
						{ label: t("no"), value: false, on: value === false },
					]
				: (field.options ?? []).map((option) => ({
						...option,
						value: option.label,
						on: several ? picked.includes(option.label) : value === option.label,
					}));
		const pick = (option: (typeof options)[number], on: boolean) => {
			if (!several) return onChange(option.value);
			// In the form's order, whatever order they were ticked in.
			const next = (field.options ?? [])
				.map((each) => each.label)
				.filter((each) => (each === option.label ? on : picked.includes(each)));
			onChange(next.length === 0 ? undefined : next);
		};
		const numbered = field.kind !== "yes_no";
		return (
			<fieldset
				className={styles.field}
				data-genui-field={field.id}
				disabled={disabled}
				onKeyDown={(event) => {
					if (!numbered || event.ctrlKey || event.metaKey || event.altKey || !/^[1-9]$/.test(event.key)) return;
					const at = Number(event.key) - 1;
					const option = options[at];
					if (option === undefined) return;
					event.preventDefault();
					pick(option, !option.on);
					event.currentTarget.querySelectorAll("input")[at]?.focus();
				}}
			>
				<legend>{label}</legend>
				{help}
				<div className={field.kind === "yes_no" ? styles.inline : styles.options}>
					{options.map((option, at) => (
						<label className={styles.option} key={option.label}>
							<input
								checked={option.on}
								name={id}
								onChange={(event) => pick(option, event.target.checked)}
								type={several ? "checkbox" : "radio"}
							/>
							<span className={styles.optionWords}>
								<span>
									{option.label}{" "}
									{"recommended" in option && option.recommended === true ? (
										<span className={styles.tag}>{t("recommended")}</span>
									) : null}
								</span>
								{"detail" in option && option.detail !== undefined ? (
									<span className={styles.quiet}>{option.detail}</span>
								) : null}
							</span>
							{numbered && at < 9 ? (
								<span aria-hidden="true" className={styles.optionKey} title={t("optionKey", at + 1)}>
									{at + 1}
								</span>
							) : null}
						</label>
					))}
				</div>
			</fieldset>
		);
	}
	const text = (typed: string) => onChange(typed.trim() === "" ? undefined : typed);
	const shared = { className: styles.input, disabled, id };
	return (
		<div className={styles.field} data-genui-field={field.id}>
			<label htmlFor={id}>{label}</label>
			{help}
			{field.kind === "long_text" ? (
				<textarea
					{...shared}
					maxLength={8_000}
					onChange={(event) => text(event.target.value)}
					rows={3}
					value={typeof value === "string" ? value : ""}
				/>
			) : field.kind === "number" ? (
				<input
					{...shared}
					onChange={(event) => {
						const typed = event.target.valueAsNumber;
						onChange(Number.isNaN(typed) ? undefined : typed);
					}}
					step="any"
					type="number"
					value={typeof value === "number" ? value : ""}
				/>
			) : (
				<input
					{...shared}
					maxLength={8_000}
					onChange={(event) => text(event.target.value)}
					type="text"
					value={typeof value === "string" ? value : ""}
				/>
			)}
		</div>
	);
}

/** What the reader sent, one line per field. */
function Sent({ form, answer }: { readonly form: FormSpec; readonly answer: FormAnswer }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.form} data-genui-sent="">
			<dl className={styles.sent}>
				{form.fields.map((field) => {
					const value = answer.values.find(({ id }) => id === field.id)?.value;
					if (value === undefined) return null;
					return (
						<div key={field.id}>
							<dt>{field.label}</dt>
							<dd>
								{typeof value === "boolean"
									? t(value ? "yes" : "no")
									: Array.isArray(value)
										? value.join(", ")
										: String(value)}
							</dd>
						</div>
					);
				})}
				{answer.note === undefined ? null : (
					<div>
						<dt>{t("note")}</dt>
						<dd>{answer.note}</dd>
					</div>
				)}
			</dl>
		</div>
	);
}
