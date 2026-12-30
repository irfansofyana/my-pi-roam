// The board kind's Settings part: repository base branch, worktree folder, setup commands, agents at once and the
// board pause switch. Only people with the board's settings tick can change them; anyone who may read sees them.

import { Button, Heading, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	SheetFrame,
	type ThingSettingsProps,
	useAction,
	useLinks,
	useMessages,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import styles from "./board.module.css";
import { type BoardId, BoardKind, type Config, type ConfigChange } from "./contract.ts";
import { SETTINGS_IN_CODING } from "./links.ts";
import { messages } from "./messages.ts";
import { kanbanPlugin } from "./plugin.ts";

/** What the Settings part reads. */
export const SETTINGS_READ = ["config"] as const;

type SettingsProps = Pick<ThingSettingsProps<typeof BoardKind, typeof SETTINGS_READ>, "held" | "readOnly"> & {
	/** Called once a save is made. */
	readonly onSaved?: () => void;
};

/** The settings sheet's id among the page's sheets. */
export const settingsSheet = (board: BoardId) => `kanban-settings-${board}`;

/** The board's settings over what the person is looking at, with the way to its name and sharing. */
export function BoardSettingsSheet({
	board,
	name,
	workspace,
	onClose,
}: {
	readonly board: BoardId;
	readonly name: string;
	readonly workspace: WorkspaceId;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useThing(BoardKind, workspace, board, SETTINGS_READ);
	return (
		<SheetFrame onClose={onClose} title={t("boardSettingsOf", name)}>
			<div className={styles.board} data-kanban-settings-sheet="">
				{hold.kind === "ready" ? <BoardSettings held={hold.held} onSaved={onClose} readOnly={false} /> : null}
				<a
					className={styles.meta}
					href={links.href({ kind: "thing", workspace, thing: board }, SETTINGS_IN_CODING)}
				>
					{t("settingsMore")}
				</a>
			</div>
		</SheetFrame>
	);
}

/** The board's Settings part. */
export function BoardSettings({ held, readOnly, onSaved }: SettingsProps) {
	const { t } = useMessages(messages);
	const config = held.data.config;
	const settings = readOnly ? undefined : held.can.settings;
	const action = useAction(held);
	const [draft, setDraft] = useState<Config>(config);
	const [setupText, setSetupText] = useState(config.setup.join("\n"));
	const [checksText, setChecksText] = useState(config.checks.join("\n"));
	// The number is kept as typed: clamping on every keystroke turned a cleared field into 1, so typing 5 gave 15.
	const [atOnceText, setAtOnceText] = useState(String(config.atOnce));
	const [localError, setLocalError] = useState<string | undefined>();
	useEffect(() => {
		setDraft(config);
		setSetupText(config.setup.join("\n"));
		setChecksText(config.checks.join("\n"));
		setAtOnceText(String(config.atOnce));
	}, [config]);
	const set = (patch: Partial<Config>) => setDraft((now) => ({ ...now, ...patch }));
	const save = async () => {
		if (settings === undefined) return;
		const setup = setupText
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line !== "");
		const checks = checksText
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line !== "");
		const worktrees = draft.worktrees.trim();
		if (worktrees === "") {
			setLocalError(t("errorWorktrees"));
			return;
		}
		setLocalError(undefined);
		const change: ConfigChange = {
			shape: draft.shape,
			checks,
			publish: draft.publish,
			base: draft.base.trim(),
			worktrees,
			setup,
			atOnce: clampAtOnce(atOnceText),
			paused: draft.paused,
			steward: draft.steward,
			agentsLand: draft.agentsLand,
		};
		const done = await action.run((ctx) => settings.configure(change, ctx));
		if (done.kind === "done") onSaved?.();
	};
	if (settings === undefined) {
		return (
			<div className={styles.settings} data-kanban-settings="">
				<Text>{t("settingsReadOnly")}</Text>
				<SettingsSummary config={config} />
			</div>
		);
	}
	return (
		<div className={styles.settings} data-kanban-settings="">
			<Text className={styles.meta}>{t("settingsNote")}</Text>
			<Heading level={3} size={6}>
				{t("settingsAgents")}
			</Heading>
			<div className={styles.formGrid}>
				<label className={styles.field}>
					<span>{t("atOnce")}</span>
					<input
						data-kanban-setting="at-once"
						disabled={action.pending}
						max={50}
						min={1}
						onBlur={() => set({ atOnce: clampAtOnce(atOnceText) })}
						onChange={(event) => setAtOnceText(event.target.value)}
						type="number"
						value={atOnceText}
					/>
				</label>
				<label className={styles.toggle}>
					<input
						checked={draft.steward}
						data-kanban-setting="steward"
						disabled={action.pending}
						onChange={(event) => set({ steward: event.target.checked })}
						type="checkbox"
					/>
					<span>{t("steward")}</span>
				</label>
				<label className={styles.toggle}>
					<input
						checked={draft.paused}
						data-kanban-setting="paused"
						disabled={action.pending}
						onChange={(event) => set({ paused: event.target.checked })}
						type="checkbox"
					/>
					<span>{t("paused")}</span>
				</label>
			</div>
			<div className={styles.formGrid}>
				<label className={styles.field}>
					<span>{t("baseBranch")}</span>
					<input
						data-kanban-setting="base"
						disabled={action.pending}
						onChange={(event) => set({ base: event.target.value })}
						placeholder="main"
						type="text"
						value={draft.base}
					/>
				</label>
				<label className={styles.field}>
					<span>{t("worktrees")}</span>
					<input
						data-kanban-setting="worktrees"
						disabled={action.pending}
						onChange={(event) => set({ worktrees: event.target.value })}
						type="text"
						value={draft.worktrees}
					/>
				</label>
			</div>
			<label className={styles.field}>
				<span>{t("setupCommands")}</span>
				<textarea
					data-kanban-setting="setup"
					disabled={action.pending}
					onChange={(event) => setSetupText(event.target.value)}
					placeholder="npm ci --ignore-scripts"
					rows={4}
					value={setupText}
				/>
			</label>
			<Heading level={3} size={6}>
				{t("settingsLanding")}
			</Heading>
			<div className={styles.formGrid}>
				<label className={styles.field}>
					<span>{t("landingShape")}</span>
					<select
						data-kanban-setting="shape"
						disabled={action.pending}
						onChange={(event) => set({ shape: event.target.value as Config["shape"] })}
						value={draft.shape}
					>
						<option value="squash">{t("shapeSquash")}</option>
						<option value="merge">{t("shapeMerge")}</option>
						<option value="rebase">{t("shapeRebase")}</option>
					</select>
				</label>
				<label className={styles.field}>
					<span>{t("publish")}</span>
					<select
						data-kanban-setting="publish"
						disabled={action.pending}
						onChange={(event) => set({ publish: event.target.value as Config["publish"] })}
						value={draft.publish}
					>
						<option value="local">{t("publishLocal")}</option>
						<option value="push">{t("publishPush")}</option>
						<option value="pr">{t("publishPr")}</option>
					</select>
				</label>
			</div>
			<label className={styles.toggle}>
				<input
					checked={draft.agentsLand}
					data-kanban-setting="agents-land"
					disabled={action.pending}
					onChange={(event) => set({ agentsLand: event.target.checked })}
					type="checkbox"
				/>
				<span>{t("agentsLand")}</span>
			</label>
			<label className={styles.field}>
				<span>{t("checks")}</span>
				<textarea
					data-kanban-setting="checks"
					disabled={action.pending}
					onChange={(event) => setChecksText(event.target.value)}
					placeholder={t("checksHint")}
					rows={2}
					value={checksText}
				/>
			</label>
			<ErrorLine text={localError ?? action.error} />
			<div className={styles.actions}>
				<Button
					data-kanban-settings-save=""
					disabled={action.pending}
					hierarchy="primary"
					onClick={() => void save()}
					type="button"
				>
					{t("save")}
				</Button>
			</div>
		</div>
	);
}

/** What people who may not change the board still see. */
function SettingsSummary({ config }: { readonly config: Config }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.settingsSummary} data-kanban-settings-summary="">
			<Text>{`${t("baseBranch")}: ${config.base || t("defaultBranch")}`}</Text>
			<Text>{`${t("worktrees")}: ${config.worktrees}`}</Text>
			<Text>{`${t("atOnce")}: ${config.atOnce}`}</Text>
			<Text>{config.paused ? t("pausedOn") : t("pausedOff")}</Text>
			<Text>{config.agentsLand ? t("agentsLandOn") : t("agentsLandOff")}</Text>
		</div>
	);
}

// Re-export the plugin id's namespace so a page test can import one stable symbol from this file.
export const settingsOwner = kanbanPlugin.id("settings");

/** A typed count as the board takes it: a whole number from 1 to 50, and 1 when the field is empty. */
function clampAtOnce(text: string): number {
	const number = Number(text.trim());
	if (!Number.isFinite(number)) return 1;
	return Math.max(1, Math.min(50, Math.floor(number) || 1));
}
