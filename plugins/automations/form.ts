// What the automation form works out without drawing anything: which of a person's edits still differ from what is
// saved, what is wrong with a field before the server is asked, and a moment as a date-time field writes it.

import type { Settings, SettingsChange } from "./contract.ts";
import { nextAfter, parseCron, ScheduleError, validateZone } from "./schedule.ts";

/** Whether two settings values say the same; a field left out is one that is `undefined`. */
function same(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
	if (Array.isArray(a) !== Array.isArray(b)) return false;
	const [left, right] = [a as Record<string, unknown>, b as Record<string, unknown>];
	return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) => same(left[key], right[key]));
}

/** A person's unsaved edits: the settings as they had made them, `to`, and the saved ones they started `from`. */
export type Kept = { readonly from: Settings; readonly to: Settings };

/** The parts of the settings made of fields of their own; anything else, such as a model or a list, is one value. */
const PARTS: ReadonlySet<string> = new Set(["trigger", "rule", "target", "limits"]);

type Fields = Readonly<Record<string, unknown>>;

function fieldsOnto(saved: Fields, from: Fields, to: Fields): Fields {
	const keys = new Set([...Object.keys(saved), ...Object.keys(from), ...Object.keys(to)]);
	return Object.fromEntries(
		[...keys].map((key) => {
			if (same(from[key], to[key])) return [key, saved[key]];
			if (!PARTS.has(key)) return [key, to[key]];
			const [now, before, after] = [saved[key] as Fields, from[key] as Fields, to[key] as Fields];
			// Another kind of trigger or rule has other fields: there the person's own stands whole.
			const alike = now.kind === before.kind && before.kind === after.kind;
			return [key, alike ? fieldsOnto(now, before, after) : after];
		}),
	);
}

/**
 * `saved` with the fields a person changed put on top. A field they left alone is as saved now, even when someone else
 * changed it since they started; where both changed one, the edit wins.
 */
export const editsOnto = (saved: Settings, { from, to }: Kept): Settings =>
	fieldsOnto(saved, from, to) as unknown as Settings;

/** The parts of `next` that differ from `saved`, which are what Save sends; `null` when none does. */
export function editsOf(saved: Settings, next: SettingsChange): SettingsChange | null {
	const edits = Object.entries(next).filter(
		([key, value]) => value !== undefined && !same(value, saved[key as keyof Settings]),
	);
	return edits.length === 0 ? null : (Object.fromEntries(edits) as SettingsChange);
}

/** What is wrong with a form: the field to mend, by its `data-automation-field`, and the message that says how. */
export type Problem = { readonly field: string } & (
	| {
			readonly say: "noPrompt" | "noTargetSession" | "badTime" | "badZone" | "badOnce" | "badFilter";
	  }
	| { readonly say: "badCron"; readonly why: string }
	| { readonly say: "badNumber"; readonly min: number; readonly max: number }
	| { readonly say: "tooLong"; readonly max: number }
);

const isZone = (zone: string): boolean => {
	try {
		validateZone(zone);
		return true;
	} catch {
		return false;
	}
};

const outside = (field: string, value: number, min: number, max: number): Problem | undefined =>
	Number.isInteger(value) && value >= min && value <= max ? undefined : { field, say: "badNumber", min, max };

const longer = (field: string, value: string, max: number): Problem | undefined =>
	value.length <= max ? undefined : { field, say: "tooLong", max };

/** What is wrong with when `settings` run; `undefined` when their next times can be worked out. */
export function triggerProblem({ trigger }: Settings, now: number): Problem | undefined {
	if (trigger.kind === "webhook") {
		if (trigger.filters.some((each) => each.path.trim() === "" || each.in?.length === 0))
			return { field: "filters", say: "badFilter" };
		return (
			longer("dedupe-key", trigger.dedupeKey ?? "", 200) ??
			longer("coalesce-key", trigger.coalesceKey ?? "", 200) ??
			(trigger.coalesceSeconds === undefined
				? undefined
				: outside("coalesce-seconds", trigger.coalesceSeconds, 10, 3_600))
		);
	}
	const { rule } = trigger;
	switch (rule.kind) {
		case "once":
			return Date.parse(rule.at) > now ? undefined : { field: "once-at", say: "badOnce" };
		case "interval":
			return outside("minutes", rule.minutes, 5, 525_600);
		case "fixed":
			if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time)) return { field: "time", say: "badTime" };
			return isZone(rule.timeZone) ? undefined : { field: "time-zone", say: "badZone" };
		case "cron":
			if (!isZone(rule.timeZone)) return { field: "time-zone", say: "badZone" };
			try {
				parseCron(rule.expression);
				nextAfter(rule, now);
				return undefined;
			} catch (error) {
				if (error instanceof ScheduleError) return { field: "cron", say: "badCron", why: error.message };
				throw error;
			}
	}
}

/** The first thing to mend in `settings`, from the top of the form; `undefined` when they can be saved. */
export function problemOf(settings: Settings, now: number): Problem | undefined {
	const { description, prompt, target, trigger, limits } = settings;
	return (
		longer("description", description, 2_000) ??
		triggerProblem(settings, now) ??
		(prompt.trim() === "" ? { field: "prompt", say: "noPrompt" } : longer("prompt", prompt, 50_000)) ??
		(target.mode === "existing_session"
			? target.session === ""
				? { field: "session", say: "noTargetSession" }
				: undefined
			: longer("title", target.title, 200)) ??
		(trigger.kind === "webhook"
			? outside("per-hour", limits.perHour, 1, 600)
			: outside("catch-up", limits.catchUpHours, 0, 168))
	);
}

/** The moment `ms` as people read it, without its seconds; in `timeZone`, or the browser's own. */
export const whenText = (ms: number, timeZone?: string): string =>
	new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short", timeZone });

const two = (value: number) => String(value).padStart(2, "0");

/** The moment `iso` as a `datetime-local` field writes it, in the browser's own zone; `""` when it is no moment. */
export function localInput(iso: string): string {
	const at = new Date(iso);
	if (Number.isNaN(at.getTime())) return "";
	const date = `${String(at.getFullYear()).padStart(4, "0")}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
	return `${date}T${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** What a `datetime-local` field wrote, as the moment it names; `""` while it is empty. */
export function isoOf(input: string): string {
	const at = new Date(input);
	return Number.isNaN(at.getTime()) ? "" : at.toISOString();
}
