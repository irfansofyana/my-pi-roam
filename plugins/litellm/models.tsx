// A gateway's models in its Settings: a search and groups over the list, one short row per model, and the row pressed
// open to its settings (`model-settings.tsx`). What is typed there stays typed while the list is searched or another
// model is opened.

import { Button, SegmentedControl } from "@earendil-works/elanor-react";
import {
	ExpandLessIcon,
	ExpandMoreIcon,
	RowList,
	RowNote,
	SearchField,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useId, useLayoutEffect, useRef, useState } from "react";
import styles from "./litellm-settings.module.css";
import { messages } from "./messages.ts";
import { API_NAMES, inGroup, MODEL_GROUPS, type ModelGroup, matchesQuery } from "./model-filter.ts";
import { changedIn, type Draft, ModelSettings, price, type SaveOverride, tokens } from "./model-settings.tsx";
import type { ModelView } from "./own.ts";

/** The models: the search, the groups and the rows. */
export function ModelsList({
	models,
	onSave,
}: {
	readonly models: readonly ModelView[];
	readonly onSave: SaveOverride;
}) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const [group, setGroup] = useState<ModelGroup>("all");
	const [open, setOpen] = useState<string | undefined>(undefined);
	const root = useRef<HTMLDivElement>(null);
	const find = useRef<HTMLDivElement>(null);
	const empty = models.length === 0;
	// The open model's name sticks right under the search, whose height changes with what it says.
	useLayoutEffect(() => {
		if (empty || find.current === null) return;
		const watch = new ResizeObserver(() => {
			root.current?.style.setProperty("--litellm-find", `${find.current?.offsetHeight ?? 0}px`);
		});
		watch.observe(find.current);
		return () => watch.disconnect();
	}, [empty]);
	const [drafts, setDrafts] = useState<Readonly<Record<string, Draft>>>({});
	if (empty) return <RowNote>{t("noModels")}</RowNote>;
	const names: Record<ModelGroup, string> = {
		all: t("groupAll"),
		thinking: t("groupThinking"),
		customized: t("overridden"),
		hidden: t("hidden"),
	};
	const groups = MODEL_GROUPS.map((each) => ({ each, count: models.filter((model) => inGroup(model, each)).length }))
		// An empty group is not offered, unless it is the one just emptied.
		.filter(({ each, count }) => each === "all" || each === group || count > 0);
	// The open model stays in its group's list: turning its thinking off would otherwise take it from under the hand.
	const shown = models.filter((model) => matchesQuery(model, query) && (inGroup(model, group) || model.id === open));
	return (
		<div data-litellm-models="" ref={root}>
			<div className={styles.find} ref={find}>
				<SearchField
					clearLabel={t("searchClear")}
					data={{ "data-litellm-search": "" }}
					onChange={setQuery}
					placeholder={t("search")}
					value={query}
				/>
				<div className={styles.groups}>
					{groups.length === 1 ? null : (
						<SegmentedControl.Root
							aria-label={t("groups")}
							className={styles.groupList}
							density="compact"
							onValueChange={(next) => setGroup(MODEL_GROUPS.find((each) => each === next[0]) ?? "all")}
							value={[group]}
						>
							{groups.map(({ each, count }) => (
								<SegmentedControl.Item data-litellm-group={each} key={each} value={each}>
									<span className={styles.group}>
										{names[each]} <span className={styles.count}>{count}</span>
									</span>
								</SegmentedControl.Item>
							))}
						</SegmentedControl.Root>
					)}
					<span aria-live="polite" className={styles.found} data-litellm-found="">
						{query.trim() === "" ? null : t("found", shown.length, models.length)}
					</span>
				</div>
			</div>
			{shown.length === 0 ? (
				<div className={styles.none} data-litellm-none="">
					<p>{query.trim() === "" ? t("groupEmpty") : t("searchNone", query.trim())}</p>
					<Button
						density="compact"
						hierarchy="secondary"
						onClick={() => {
							setQuery("");
							setGroup("all");
						}}
					>
						{t("showAll")}
					</Button>
				</div>
			) : (
				<RowList>
					{shown.map((model) => (
						<ModelRow
							draft={drafts[model.id] ?? {}}
							key={model.id}
							model={model}
							onDraft={(draft) => setDrafts((now) => ({ ...now, [model.id]: draft }))}
							onSave={onSave}
							onToggle={() => setOpen((now) => (now === model.id ? undefined : model.id))}
							open={open === model.id}
						/>
					))}
				</RowList>
			)}
		</div>
	);
}

/** One model: its name, what it is set to in a line, and, open, its settings. */
function ModelRow({
	model,
	open,
	draft,
	onToggle,
	onDraft,
	onSave,
}: {
	readonly model: ModelView;
	readonly open: boolean;
	readonly draft: Draft;
	readonly onToggle: () => void;
	readonly onDraft: (draft: Draft) => void;
	readonly onSave: SaveOverride;
}) {
	const { t } = useMessages(messages);
	const id = useId();
	const { input, output } = model.cost;
	const facts = [
		API_NAMES[model.api],
		t("limitsSummary", tokens(model.contextWindow), tokens(model.maxTokens)),
		input === 0 && output === 0 ? t("noPrice") : t("costSummary", price(input), price(output)),
	];
	return (
		<li
			className={styles.model}
			data-hidden-model={model.hidden ? "" : undefined}
			data-litellm-model={model.id}
			data-open={open ? "" : undefined}
		>
			<button
				aria-controls={open ? id : undefined}
				aria-expanded={open}
				className={styles.modelOpen}
				data-litellm-model-open=""
				onClick={onToggle}
				type="button"
			>
				<span className={styles.modelText}>
					<span className={styles.modelHead}>
						<span className={styles.modelName}>{model.name}</span>
						{model.reasoning ? <span className={styles.badge}>{t("groupThinking")}</span> : null}
						{model.images ? <span className={styles.badge}>{t("images")}</span> : null}
						{model.tools ? null : <span className={styles.badge}>{t("noTools")}</span>}
						{model.overridden ? <span className={styles.badge}>{t("overridden")}</span> : null}
						{model.hidden ? <span className={styles.badge}>{t("hidden")}</span> : null}
						{changedIn(model, draft).length > 0 ? (
							<span className={styles.badge} data-litellm-unsaved="">
								{t("unsaved")}
							</span>
						) : null}
					</span>
					{model.name === model.id ? null : <span className={styles.modelId}>{model.id}</span>}
					<span className={styles.modelMeta}>{facts.join(" · ")}</span>
				</span>
				<span className={styles.chevron}>{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}</span>
			</button>
			{open ? (
				<div className={styles.editor} id={id}>
					<ModelSettings draft={draft} model={model} onDraft={onDraft} onSave={onSave} />
				</div>
			) : null}
		</li>
	);
}
