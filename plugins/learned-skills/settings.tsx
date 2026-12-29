// The learned skills plugin's page parts: the store's Settings (pending drafts to approve or reject, the active
// skills, the two limits) and the tools kind's Settings and make form (its switches and the approval mode).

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
	DEFAULT_INDEX_LIMIT,
	DEFAULT_MAX_ACTIVE,
	SKILL_TOOLS,
	type SkillChange,
	type SkillSwitch,
	type SkillsKind,
	type SkillTool,
	SkillToolsKind,
	type Skill as SkillType,
} from "./contract.ts";
import { applyEdits, diffLines } from "./edits.ts";
import { messages } from "./messages.ts";
import styles from "./settings.module.css";

/** What the store's Settings part reads. */
export const SKILLS_SETTINGS_READ = ["active", "pending", "changes", "maxActive", "indexLimit"] as const;

/** What the tools kind's Settings part reads. */
export const TOOLS_SETTINGS_READ = ["disabled", "approval"] as const;

/** Presets for the active-skill limit. */
const MAX_ACTIVE_PRESETS = [10, 20, 30, 50, 100];

/** Presets for the index character budget. */
const INDEX_LIMIT_PRESETS = [1_000, 1_500, 2_000, 3_000, 4_000];

/** Each tool's label key. */
const SWITCH_LABELS = {
	create: "switchCreate",
	patch: "switchPatch",
	view: "switchView",
	list: "switchList",
	remove: "switchRemove",
} as const satisfies Record<SkillTool, string>;

/** Each approval mode's label key. */
const APPROVAL_LABELS = {
	review: "approvalReview",
	auto: "approvalAuto",
	off: "approvalOff",
} as const satisfies Record<Approval, string>;

/** The index characters `list` costs. */
function indexChars(list: readonly SkillType[]): number {
	return list.reduce((total, skill) => total + skill.name.length + skill.description.length + 4, 0);
}

/** The store's Settings part. */
export function SkillsSettings({ held, readOnly }: ThingSettingsProps<typeof SkillsKind, typeof SKILLS_SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const active = useWatch(held.can.read?.active);
	const pending = useWatch(held.can.read?.pending);
	const changes = useWatch(held.can.read?.changes);
	const maxActive = useWatch(held.can.read?.maxActive);
	const indexLimit = useWatch(held.can.read?.indexLimit);
	const curate = readOnly ? undefined : held.can.curate;
	const action = useAction(held);
	const limit = useAction(held);
	if (
		active === undefined ||
		pending === undefined ||
		changes === undefined ||
		maxActive === undefined ||
		indexLimit === undefined
	)
		return null;
	const chars = indexChars(active);
	return (
		<div data-skills-settings>
			<RowNote>{t("settingsNote")}</RowNote>
			<RowHeading>{t("pendingHeading")}</RowHeading>
			{pending.length + changes.length === 0 ? (
				<RowNote data={{ "data-skills-pending-none": "" }}>{t("pendingNone")}</RowNote>
			) : (
				<RowList data={{ "data-skills-pending-list": "" }}>
					{pending.map((skill) => (
						<SkillItem data={{ "data-skills-pending": skill.id }} draft key={skill.id} skill={skill}>
							{curate === undefined ? null : (
								<>
									<Button
										data-skill-reject
										density="compact"
										hierarchy="tertiary"
										pending={action.pending}
										onClick={() => void action.run((ctx) => curate.reject({ skill: skill.id }, ctx))}
									>
										{t("reject")}
									</Button>
									<Button
										data-skill-approve
										density="compact"
										hierarchy="secondary"
										pending={action.pending}
										onClick={() => void action.run((ctx) => curate.approve({ skill: skill.id }, ctx))}
									>
										{t("approve")}
									</Button>
								</>
							)}
						</SkillItem>
					))}
					{changes.map((change) => (
						<li className={styles.entry} data-skill-change={change.id} key={change.id}>
							<div className={styles.words}>
								<span className={styles.text}>{change.name}</span>
								<span className={styles.meta}>
									{t(change.kind === "remove" ? "changeRemove" : "changeEdit")}
								</span>
							</div>
							{curate === undefined ? null : (
								<div className={styles.actions}>
									<Button
										data-skill-reject
										density="compact"
										hierarchy="tertiary"
										pending={action.pending}
										onClick={() => void action.run((ctx) => curate.reject({ skill: change.id }, ctx))}
									>
										{t(change.kind === "remove" ? "keep" : "reject")}
									</Button>
									<Button
										data-skill-approve
										density="compact"
										hierarchy="secondary"
										pending={action.pending}
										onClick={() => void action.run((ctx) => curate.approve({ skill: change.id }, ctx))}
									>
										{t(change.kind === "remove" ? "remove" : "approve")}
									</Button>
								</div>
							)}
							<ChangeBody
								change={change}
								body={active.find((skill) => skill.id === change.skill)?.body}
								approving={action.pending}
							/>
						</li>
					))}
				</RowList>
			)}
			<RowHeading>{t("skillsHeading")}</RowHeading>
			{active.length === 0 ? (
				<RowNote data={{ "data-skills-active-none": "" }}>{t("skillsNone")}</RowNote>
			) : (
				<RowList data={{ "data-skills-active-list": "" }}>
					{active.map((skill) => (
						<SkillItem data={{ "data-skill": skill.id }} key={skill.id} skill={skill}>
							{curate === undefined ? null : (
								<Button
									data-skill-remove
									density="compact"
									hierarchy="tertiary"
									pending={action.pending}
									onClick={() => void action.run((ctx) => curate.remove({ skill: skill.id }, ctx))}
								>
									{t("remove")}
								</Button>
							)}
						</SkillItem>
					))}
				</RowList>
			)}
			<ErrorLine text={action.error} />
			<RowHeading>{t("limitsHeading")}</RowHeading>
			<RowList>
				<LimitRow
					data={{ "data-skills-max-active": "" }}
					label={t("maxActive")}
					description={`${t("maxActiveNote")} ${t("used", active.length, maxActive)}`}
					format={(count) => t("skills", count)}
					presets={MAX_ACTIVE_PRESETS}
					value={maxActive}
					pending={limit.pending}
					onPick={
						curate === undefined
							? undefined
							: (value) => void limit.run((ctx) => curate.configure({ maxActive: value }, ctx))
					}
				/>
				<LimitRow
					data={{ "data-skills-index-limit": "" }}
					label={t("indexLimit")}
					description={`${t("indexLimitNote")} ${t("used", chars, indexLimit)}`}
					format={(count) => t("chars", count)}
					presets={INDEX_LIMIT_PRESETS}
					value={indexLimit}
					pending={limit.pending}
					onPick={
						curate === undefined
							? undefined
							: (value) => void limit.run((ctx) => curate.configure({ indexLimit: value }, ctx))
					}
				/>
			</RowList>
			<ErrorLine text={limit.error} />
		</div>
	);
}

/** One skill: its name and description, a draft's instructions too, and at its end what the person may do with it. */
function SkillItem({
	skill,
	draft = false,
	data,
	children,
}: {
	readonly skill: SkillType;
	readonly draft?: boolean;
	readonly data: Readonly<Record<`data-${string}`, string>>;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<li className={styles.entry} {...data}>
			<div className={styles.words}>
				<span className={styles.text} data-skill-name>
					{skill.name}
				</span>
				<span className={styles.meta} data-skill-description>
					{skill.description}
				</span>
				{skill.replaces === undefined ? null : (
					<span className={styles.meta} data-skill-revision>
						{t("revision")}
					</span>
				)}
			</div>
			{children === null ? null : <div className={styles.actions}>{children}</div>}
			{draft ? (
				<pre className={styles.body} data-skill-body>
					{skill.body}
				</pre>
			) : null}
		</li>
	);
}

/** The sign before a line of a diff. */
const SIGNS = { same: "  ", was: "- ", now: "+ ", gap: "" } as const;

/**
 * What `change` does to `body`, its skill's instructions now: the lines an edit takes away and puts in, or, for a
 * deletion, all that goes. An edit that no longer fits says so, but not while it is `approving`: the body then moves
 * under it because it was made.
 */
export function ChangeBody({
	change,
	body,
	approving,
}: {
	readonly change: SkillChange;
	readonly body: string | undefined;
	readonly approving: boolean;
}) {
	const { t } = useMessages(messages);
	const next = body === undefined ? undefined : applyEdits(body, change.edits);
	if (body === undefined || next === undefined) {
		if (approving) return null;
		return <RowNote data={{ "data-skill-change-stale": "" }}>{t("changedSince")}</RowNote>;
	}
	if (change.kind === "remove") {
		return (
			<pre className={styles.body} data-skill-body>
				{body}
			</pre>
		);
	}
	return (
		<pre className={styles.body} data-skill-diff>
			{diffLines(body, next).map(({ kind, text }, at) => {
				const Line = kind === "was" ? "del" : kind === "now" ? "ins" : "span";
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: a diff's lines have no identity but their place.
					<Line className={styles.line} data-diff={kind} key={at}>
						{kind === "gap" ? "…" : `${SIGNS[kind]}${text}`}
					</Line>
				);
			})}
		</pre>
	);
}

/** The fields the tools form edits. */
type ToolsFields = { readonly disabled: readonly SkillSwitch[]; readonly approval: Approval };

/** What the tools make form hands over. */
type ToolsProps = MakeProps<{ disabled?: SkillSwitch[]; approval?: Approval }>;

/** The kind's first values: every switch on, review mode. */
const TOOLS_FIRST: ToolsFields = { disabled: [], approval: "review" };

/** What the make form starts from of the tools it overrides. */
const TOOLS_OVERRIDE_READ = ["disabled", "approval"] as const;

/** The tools make form: from the one it overrides (Override here), else the first values. */
export function SkillToolsMake({ overrides, ...props }: ToolsProps) {
	return overrides === undefined ? (
		<ToolsForm {...props} start={TOOLS_FIRST} />
	) : (
		<FromThing {...props} thing={overrides} />
	);
}

/** The make form starting from `thing`'s fields. */
function FromThing({ thing, ...props }: ToolsProps & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		SkillToolsKind,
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
export function SkillToolsSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof SkillToolsKind, typeof TOOLS_SETTINGS_READ>) {
	const disabled = useWatch(held.can.read?.disabled);
	const approval = useWatch(held.can.read?.approval);
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const mode = useAction(held);
	if (disabled === undefined || approval === undefined) return null;
	return (
		<Stack aria-busy={action.pending || mode.pending} data-skills-tools-settings gap="xxSmall">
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
function switched(off: readonly SkillSwitch[], tool: SkillSwitch, on: boolean): SkillSwitch[] {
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
	readonly onSwitch: ((tool: SkillSwitch, on: boolean) => void) | undefined;
	readonly pending: boolean;
	readonly row?: typeof CheckRow;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			<RowNote>{t("toolsNote")}</RowNote>
			<RowList data={{ "data-skills-switches": "" }}>
				{SKILL_TOOLS.map((tool) => (
					<Row
						checked={!fields.disabled.includes(tool)}
						data={{ "data-skills-switch": tool }}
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
					data={{ "data-skills-approval": "" }}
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

/** Default limits exported for tests and the README. */
export const LIMIT_DEFAULTS = { maxActive: DEFAULT_MAX_ACTIVE, indexLimit: DEFAULT_INDEX_LIMIT } as const;
