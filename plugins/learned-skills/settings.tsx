// The learned skills plugin's page parts: the store's Settings (pending drafts to approve or reject, the active
// skills, the two limits) and the tools kind's Settings and make form (its switches and the approval mode).

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { MANAGE } from "@earendil-works/pi-roam/v1/harness";
import {
	CheckRow,
	ErrorLine,
	type MakeProps,
	PickRow,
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
import { useState } from "react";
import {
	APPROVALS,
	type Approval,
	DEFAULT_INDEX_LIMIT,
	DEFAULT_MAX_ACTIVE,
	SKILL_TOOLS,
	type SkillSwitch,
	type SkillsKind,
	type SkillTool,
	SkillToolsKind,
	type Skill as SkillType,
} from "./contract.ts";
import { messages } from "./messages.ts";

/** What the store's Settings part reads. */
export const SKILLS_SETTINGS_READ = ["active", "pending", "maxActive", "indexLimit"] as const;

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
	const maxActive = useWatch(held.can.read?.maxActive);
	const indexLimit = useWatch(held.can.read?.indexLimit);
	const curate = readOnly ? undefined : held.can.curate;
	const action = useAction(held);
	const limit = useAction(held);
	if (active === undefined || pending === undefined || maxActive === undefined || indexLimit === undefined)
		return null;
	const chars = indexChars(active);
	return (
		<Stack gap="small" data-skills-settings>
			<RowNote>{t("settingsNote")}</RowNote>
			<RowList data={{ "data-skills-pending-list": "" }}>
				<li>
					<RowNote>{t("pendingHeading")}</RowNote>
				</li>
				{pending.length === 0 ? (
					<li>
						<Text data-skills-pending-none>{t("pendingNone")}</Text>
					</li>
				) : (
					pending.map((skill) => (
						<li key={skill.id} data-skills-pending={skill.id}>
							<Stack gap="xxSmall">
								<Text data-skill-name>{skill.name}</Text>
								<Text data-skill-description>{skill.description}</Text>
								{skill.replaces === undefined ? null : <Text data-skill-revision>{t("revision")}</Text>}
								<Text data-skill-body>{skill.body}</Text>
								{curate === undefined ? null : (
									<Stack direction="row" gap="xSmall">
										<Button
											data-skill-approve
											density="compact"
											hierarchy="secondary"
											semantic="positive"
											pending={action.pending}
											onClick={() => void action.run((ctx) => curate.approve({ skill: skill.id }, ctx))}
										>
											{t("approve")}
										</Button>
										<Button
											data-skill-reject
											density="compact"
											hierarchy="secondary"
											pending={action.pending}
											onClick={() => void action.run((ctx) => curate.reject({ skill: skill.id }, ctx))}
										>
											{t("reject")}
										</Button>
									</Stack>
								)}
							</Stack>
						</li>
					))
				)}
			</RowList>
			<RowList data={{ "data-skills-active-list": "" }}>
				<li>
					<RowNote>{t("skillsHeading")}</RowNote>
				</li>
				{active.length === 0 ? (
					<li>
						<Text data-skills-active-none>{t("skillsNone")}</Text>
					</li>
				) : (
					active.map((skill) => (
						<li key={skill.id} data-skill={skill.id}>
							<Stack gap="xxSmall">
								<Text data-skill-name>{skill.name}</Text>
								<Text data-skill-description>{skill.description}</Text>
								{curate === undefined ? null : (
									<Button
										data-skill-remove
										density="compact"
										hierarchy="tertiary"
										semantic="negative"
										pending={action.pending}
										onClick={() => void action.run((ctx) => curate.remove({ skill: skill.id }, ctx))}
									>
										{t("remove")}
									</Button>
								)}
							</Stack>
						</li>
					))
				)}
			</RowList>
			<ErrorLine text={action.error} />
			<RowList>
				<LimitRow
					data={{ "data-skills-max-active": "" }}
					label={t("maxActive")}
					description={t("maxActiveNote")}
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
					description={t("indexLimitNote")}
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
			<RowNote>{`${t("skills", active.length)} · ${t("used", chars, indexLimit)}`}</RowNote>
			<ErrorLine text={limit.error} />
		</Stack>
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
