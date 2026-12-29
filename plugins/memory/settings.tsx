// The memory plugin's page parts: the memory store's Settings (pending drafts to approve or reject, the entries,
// the two budgets) and the memory tools kind's Settings and make form (its switches and the approval mode).

import { Button, Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { MANAGE } from "@earendil-works/pi-roam/v1/harness";
import {
	CheckRow,
	ErrorLine,
	type MakeProps,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { LimitRow, ManageRow } from "@earendil-works/pi-roam/v1/web/harness";
import { type ReactNode, useState } from "react";
import {
	APPROVALS,
	type Approval,
	DEFAULT_MEMORY_LIMIT,
	DEFAULT_USER_LIMIT,
	MEMORY_TOOLS,
	type MemoryChange,
	type MemoryEntry,
	type MemoryKind,
	type MemorySwitch,
	type MemoryTarget,
	type MemoryTool,
	MemoryToolsKind,
	type MemoryType,
} from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./settings.module.css";

/** What the store's Settings part reads. */
export const MEMORY_SETTINGS_READ = ["entries", "pending", "changes", "memoryLimit", "userLimit"] as const;

/** What the tools kind's Settings part reads. */
export const TOOLS_SETTINGS_READ = ["disabled", "approval"] as const;

/** The agent notes budget presets. */
const MEMORY_LIMIT_PRESETS = [1_200, 1_600, 2_200, 3_200, 4_800];

/** The user profile budget presets. */
const USER_LIMIT_PRESETS = [800, 1_000, 1_375, 1_600, 2_200];

/** Each memory tool's label key. */
const SWITCH_LABELS = {
	add: "switchAdd",
	patch: "switchPatch",
	remove: "switchRemove",
	search: "switchSearch",
	list: "switchList",
} as const satisfies Record<MemoryTool, string>;

/** Each approval mode's label key, in the order shown. */
const APPROVAL_LABELS = {
	review: "approvalReview",
	auto: "approvalAuto",
	off: "approvalOff",
} as const satisfies Record<Approval, string>;

/** Each entry type's label key. */
export const TYPE_LABELS = {
	fact: "typeFact",
	preference: "typePreference",
	convention: "typeConvention",
	lesson: "typeLesson",
	correction: "typeCorrection",
} as const satisfies Record<MemoryType, string>;

/** Sum of the texts' characters for `target`. */
function used(list: readonly MemoryEntry[], target: MemoryTarget): number {
	return list.reduce((total, entry) => total + (entry.target === target ? entry.text.length : 0), 0);
}

/** The memory store's Settings part. */
export function MemorySettings({ held, readOnly }: ThingSettingsProps<typeof MemoryKind, typeof MEMORY_SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const entries = useWatch(held.can.read?.entries);
	const pending = useWatch(held.can.read?.pending);
	const changes = useWatch(held.can.read?.changes);
	const memoryLimit = useWatch(held.can.read?.memoryLimit);
	const userLimit = useWatch(held.can.read?.userLimit);
	const curate = readOnly ? undefined : held.can.curate;
	const action = useAction(held);
	const limit = useAction(held);
	if (
		entries === undefined ||
		pending === undefined ||
		changes === undefined ||
		memoryLimit === undefined ||
		userLimit === undefined
	)
		return null;
	const noteUsed = used(entries, "memory") + used(pending, "memory");
	const profileUsed = used(entries, "user") + used(pending, "user");
	return (
		<div data-memory-settings>
			<RowNote>{t("settingsNote")}</RowNote>
			<RowHeading>{t("pendingHeading")}</RowHeading>
			{pending.length + changes.length === 0 ? (
				<RowNote data={{ "data-memory-pending-none": "" }}>{t("pendingNone")}</RowNote>
			) : (
				<RowList data={{ "data-memory-pending-list": "" }}>
					{pending.map((entry) => (
						<Entry data={{ "data-memory-pending": entry.id }} entry={entry} key={entry.id}>
							{curate === undefined ? null : (
								<>
									<Button
										data-memory-reject
										density="compact"
										hierarchy="tertiary"
										pending={action.pending}
										onClick={() => void action.run((ctx) => curate.reject({ entry: entry.id }, ctx))}
									>
										{t("reject")}
									</Button>
									<Button
										data-memory-approve
										density="compact"
										hierarchy="secondary"
										pending={action.pending}
										onClick={() => void action.run((ctx) => curate.approve({ entry: entry.id }, ctx))}
									>
										{t("approve")}
									</Button>
								</>
							)}
						</Entry>
					))}
					{changes.map((change) => (
						<li className={styles.entry} data-memory-change={change.id} key={change.id}>
							<ChangeWords change={change} />
							{curate === undefined ? null : (
								<div className={styles.actions}>
									<Button
										data-memory-reject
										density="compact"
										hierarchy="tertiary"
										pending={action.pending}
										onClick={() => void action.run((ctx) => curate.reject({ entry: change.id }, ctx))}
									>
										{t(change.kind === "remove" ? "keep" : "reject")}
									</Button>
									<Button
										data-memory-approve
										density="compact"
										hierarchy="secondary"
										pending={action.pending}
										onClick={() => void action.run((ctx) => curate.approve({ entry: change.id }, ctx))}
									>
										{t(change.kind === "remove" ? "remove" : "approve")}
									</Button>
								</div>
							)}
						</li>
					))}
				</RowList>
			)}
			<RowHeading>{t("entriesHeading")}</RowHeading>
			{entries.length === 0 ? (
				<RowNote data={{ "data-memory-entries-none": "" }}>{t("entriesNone")}</RowNote>
			) : (
				<RowList data={{ "data-memory-entries-list": "" }}>
					{entries.map((entry) => (
						<Entry data={{ "data-memory-entry": entry.id }} entry={entry} key={entry.id}>
							{curate === undefined ? null : (
								<Button
									data-memory-remove
									density="compact"
									hierarchy="tertiary"
									pending={action.pending}
									onClick={() => void action.run((ctx) => curate.remove({ entry: entry.id }, ctx))}
								>
									{t("remove")}
								</Button>
							)}
						</Entry>
					))}
				</RowList>
			)}
			<ErrorLine text={action.error} />
			<RowHeading>{t("limitsHeading")}</RowHeading>
			<RowList>
				<LimitRow
					data={{ "data-memory-limit": "" }}
					label={t("memoryLimit")}
					description={`${t("memoryLimitNote")} ${t("used", noteUsed, memoryLimit)}`}
					format={(count) => t("chars", count)}
					presets={MEMORY_LIMIT_PRESETS}
					value={memoryLimit}
					pending={limit.pending}
					onPick={
						curate === undefined
							? undefined
							: (value) => void limit.run((ctx) => curate.configure({ memoryLimit: value }, ctx))
					}
				/>
				<LimitRow
					data={{ "data-user-limit": "" }}
					label={t("userLimit")}
					description={`${t("userLimitNote")} ${t("used", profileUsed, userLimit)}`}
					format={(count) => t("chars", count)}
					presets={USER_LIMIT_PRESETS}
					value={userLimit}
					pending={limit.pending}
					onPick={
						curate === undefined
							? undefined
							: (value) => void limit.run((ctx) => curate.configure({ userLimit: value }, ctx))
					}
				/>
			</RowList>
			<ErrorLine text={limit.error} />
		</div>
	);
}

/** One entry: its text, whose it is and its type below, and at its end what the person may do with it. */
function Entry({
	entry,
	data,
	children,
}: {
	readonly entry: MemoryEntry;
	readonly data: Readonly<Record<`data-${string}`, string>>;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<li className={styles.entry} {...data}>
			<div className={styles.words}>
				<span className={styles.text} data-memory-entry-text>
					{entry.text}
				</span>
				<span className={styles.meta} data-memory-entry-target>
					{t(entry.target === "user" ? "profileLabel" : "notesLabel")} · {t(TYPE_LABELS[entry.type])}
				</span>
			</div>
			{children === null ? null : <div className={styles.actions}>{children}</div>}
		</li>
	);
}

/** A proposed change in words: what it takes away, what it puts there, and what kind of entry it is. */
export function ChangeWords({ change }: { readonly change: MemoryChange }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.words}>
			<del className={styles.was} data-memory-change-was="">
				{change.was}
			</del>
			{change.kind === "remove" ? null : (
				<ins className={styles.now} data-memory-change-now="">
					{change.text}
				</ins>
			)}
			<span className={styles.meta} data-memory-change-kind="">
				{t(change.kind === "remove" ? "changeRemove" : "changeEdit")} ·{" "}
				{t(change.target === "user" ? "profileLabel" : "notesLabel")} · {t(TYPE_LABELS[change.type])}
			</span>
		</div>
	);
}

/** The fields the tools form edits. */
type ToolsFields = { readonly disabled: readonly MemorySwitch[]; readonly approval: Approval };

/** What the tools make form hands over. */
type ToolsProps = MakeProps<{ disabled?: MemorySwitch[]; approval?: Approval }>;

/** The kind's first values: every switch on, review mode. */
const TOOLS_FIRST: ToolsFields = { disabled: [], approval: "review" };

/** What the make form starts from of the tools it overrides. */
const TOOLS_OVERRIDE_READ = ["disabled", "approval"] as const;

/** The tools make form: from the one it overrides (Override here), else the first values. */
export function MemoryToolsMake({ overrides, ...props }: ToolsProps) {
	return overrides === undefined ? (
		<ToolsForm {...props} start={TOOLS_FIRST} />
	) : (
		<FromThing {...props} thing={overrides} />
	);
}

/** The make form starting from `thing`'s fields. */
function FromThing({ thing, ...props }: ToolsProps & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		MemoryToolsKind,
		props.workspace,
		thing,
		TOOLS_OVERRIDE_READ,
		(data): ToolsFields => ({ disabled: data.disabled, approval: data.approval }),
		TOOLS_FIRST,
	);
	return start === undefined ? null : <ToolsForm {...props} start={start} />;
}

/** The make form over `start`, each change telling the frame. */
function ToolsForm({ blocked, onState, prefill, start }: ToolsProps & { readonly start: ToolsFields }) {
	const [fields, setFields] = useState<ToolsFields>({
		disabled: prefill?.disabled === undefined ? start.disabled : [...prefill.disabled],
		approval: prefill?.approval ?? start.approval,
	});
	useMakeState(
		onState,
		() => ({
			kind: "ready",
			input: { disabled: [...fields.disabled], approval: fields.approval },
		}),
		[fields],
	);
	return (
		<ToolsRows
			fields={fields}
			pending={blocked}
			onApproval={(approval) => setFields({ ...fields, approval })}
			onSwitch={
				blocked ? undefined : (tool, on) => setFields({ ...fields, disabled: switched(fields.disabled, tool, on) })
			}
			row={CheckRow}
		/>
	);
}

/** The tools Settings part. */
export function MemoryToolsSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof MemoryToolsKind, typeof TOOLS_SETTINGS_READ>) {
	const disabled = useWatch(held.can.read?.disabled);
	const approval = useWatch(held.can.read?.approval);
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const mode = useAction(held);
	if (disabled === undefined || approval === undefined) return null;
	return (
		<Stack aria-busy={action.pending || mode.pending} data-memory-tools-settings gap="xxSmall">
			<ToolsRows
				fields={{ disabled, approval }}
				error={action.error}
				modeError={mode.error}
				pending={mode.pending}
				onApproval={
					edit === undefined
						? undefined
						: (next) => void mode.run((ctx) => edit.configure({ approval: next }, ctx))
				}
				onSwitch={
					edit === undefined || action.pending
						? undefined
						: (tool, on) => void action.run((ctx) => edit.switchTool({ tool, on }, ctx))
				}
			/>
		</Stack>
	);
}

/** `off` with `tool` switched on or off. */
function switched(off: readonly MemorySwitch[], tool: MemorySwitch, on: boolean): MemorySwitch[] {
	return on ? off.filter((name) => name !== tool) : [...off, tool];
}

/** The tools rows shared by the make form and Settings. */
function ToolsRows({
	fields,
	error,
	modeError,
	onApproval,
	onSwitch,
	pending,
	row: Row = SwitchRow,
}: {
	readonly fields: ToolsFields;
	readonly error?: string;
	readonly modeError?: string;
	readonly onApproval: ((approval: Approval) => void) | undefined;
	readonly onSwitch: ((tool: MemorySwitch, on: boolean) => void) | undefined;
	readonly pending: boolean;
	readonly row?: typeof CheckRow;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			<RowNote>{t("toolsNote")}</RowNote>
			<RowList data={{ "data-memory-switches": "" }}>
				{MEMORY_TOOLS.map((tool) => (
					<Row
						checked={!fields.disabled.includes(tool)}
						data={{ "data-memory-switch": tool }}
						key={tool}
						label={t(SWITCH_LABELS[tool])}
						onChange={onSwitch === undefined ? undefined : (on) => onSwitch(tool, on)}
					/>
				))}
				<ManageRow
					row={Row}
					off={fields.disabled}
					onSwitch={onSwitch === undefined ? undefined : (on) => onSwitch(MANAGE, on)}
				/>
				{error === undefined ? null : (
					<li>
						<ErrorLine text={error} />
					</li>
				)}
				<PickRow
					presentation="dropdown"
					pending={pending}
					data={{ "data-memory-approval": "" }}
					label={t("approval")}
					options={APPROVALS.map((value) => ({ value, label: t(APPROVAL_LABELS[value]) }))}
					value={fields.approval}
					onPick={onApproval}
				/>
			</RowList>
			<ErrorLine text={modeError} />
		</>
	);
}

/** Default budgets exported for tests and the README. */
export const LIMIT_DEFAULTS = { memoryLimit: DEFAULT_MEMORY_LIMIT, userLimit: DEFAULT_USER_LIMIT } as const;
