// Schedule evaluation with no runtime dependencies: once, interval, fixed wall-clock time on chosen weekdays, and
// standard 5-field cron, all in an explicit IANA time zone. DST: a skipped wall time runs at the first valid instant
// after the gap; a repeated wall time runs once at its first occurrence. Times are epoch milliseconds.

import type { ScheduleRule } from "./contract.ts";

/** A schedule error surfaced to people and agents. */
export class ScheduleError extends Error {}

/** A local calendar date/time in a zone. */
export type LocalParts = {
	readonly year: number;
	readonly month: number;
	readonly day: number;
	readonly hour: number;
	readonly minute: number;
};

const FORMATTERS = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
	validateZone(timeZone);
	let made = FORMATTERS.get(timeZone);
	if (made === undefined) {
		made = new Intl.DateTimeFormat("en-US", {
			timeZone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
		});
		FORMATTERS.set(timeZone, made);
	}
	return made;
}

/** Throws `ScheduleError` when `timeZone` is not an IANA zone Intl knows. */
export function validateZone(timeZone: string): void {
	if (timeZone === "") throw new ScheduleError("time zone is empty");
	try {
		new Intl.DateTimeFormat("en-US", { timeZone }).format(0);
	} catch {
		throw new ScheduleError(`unknown time zone: ${timeZone}`);
	}
}

/** The local calendar date/time of epoch `ms` in `timeZone`. */
export function localParts(ms: number, timeZone: string): LocalParts {
	const parts = formatter(timeZone).formatToParts(new Date(ms));
	const pick = (type: Intl.DateTimeFormatPartTypes): number => {
		const part = parts.find((each) => each.type === type);
		if (part === undefined) throw new ScheduleError(`time zone ${timeZone} did not answer ${type}`);
		return Number(part.value);
	};
	return {
		year: pick("year"),
		month: pick("month"),
		day: pick("day"),
		hour: pick("hour") % 24,
		minute: pick("minute"),
	};
}

/** Epoch ms of a UTC guess for local date/time; `undefined` if `timeZone` isn't valid. */
function guessUtc(year: number, month: number, day: number, hour: number, minute: number): number {
	return Date.UTC(year, month - 1, day, hour, minute);
}

function sameParts(a: LocalParts, y: number, m: number, d: number, h: number, min: number): boolean {
	return a.year === y && a.month === m && a.day === d && a.hour === h && a.minute === min;
}

/**
 * Epoch ms of local date/time `y-m-d h:min` in `timeZone`, or the first valid instant after a DST gap when that wall
 * time doesn't exist. A repeated wall time resolves to its first occurrence.
 */
export function zonedToUtc(y: number, m: number, d: number, h: number, min: number, timeZone: string): number {
	const target = guessUtc(y, m, d, h, min);
	// Offset estimate at the target instant, then one correction (handles DST boundaries).
	const p0 = localParts(target, timeZone);
	let t = target - (guessUtc(p0.year, p0.month, p0.day, p0.hour, p0.minute) - target);
	const p1 = localParts(t, timeZone);
	t = target - (guessUtc(p1.year, p1.month, p1.day, p1.hour, p1.minute) - t);
	const p = localParts(t, timeZone);
	if (sameParts(p, y, m, d, h, min)) {
		// Fall-back repeats a wall time: move back to the first occurrence.
		for (let back = 60; back >= 1; back -= 1) {
			const earlier = t - back * 60_000;
			const q = localParts(earlier, timeZone);
			if (sameParts(q, y, m, d, h, min)) t = earlier;
			else if (t - earlier > 180 * 60_000) break;
		}
		return t;
	}
	// DST gap: find the earliest valid instant on that date whose local wall time is at or after the requested one.
	const targetMinutes = h * 60 + min;
	for (let delta = -18 * 60; delta <= 18 * 60; delta += 1) {
		const candidate = target + delta * 60_000;
		const q = localParts(candidate, timeZone);
		if (q.year !== y || q.month !== m || q.day !== d) continue;
		if (q.hour * 60 + q.minute >= targetMinutes) return candidate;
	}
	// Unusual zone shift: return the corrected instant (still deterministic).
	return t;
}

/** Parse `HH:MM`. */
export function parseTimeOfDay(text: string): { hour: number; minute: number } {
	const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
	if (match === null) throw new ScheduleError(`time must be HH:MM, got ${JSON.stringify(text)}`);
	return { hour: Number(match[1]), minute: Number(match[2]) };
}

const NAMES_MONTH = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const NAMES_DAY = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

type CronField = ReadonlySet<number>;

export type CronSpec = {
	readonly minute: CronField;
	readonly hour: CronField;
	readonly dom: CronField;
	readonly month: CronField;
	readonly dow: CronField;
	readonly domStar: boolean;
	readonly dowStar: boolean;
};

const CRON_PRESETS: Record<string, string> = {
	"@hourly": "0 * * * *",
	"@daily": "0 0 * * *",
	"@weekly": "0 0 * * 0",
	"@monthly": "0 0 1 * *",
	"@yearly": "0 0 1 1 *",
};

function parseCronField(
	field: string,
	min: number,
	max: number,
	names: readonly string[] | undefined,
	what: string,
): CronField {
	if (field === "") throw new ScheduleError(`empty ${what} field`);
	const allowed = new Set<number>();
	let _star = field === "*";
	for (const raw of field.split(",")) {
		if (raw === "") throw new ScheduleError(`empty item in ${what} field`);
		let range = raw;
		let step = 1;
		const slash = raw.indexOf("/");
		if (slash >= 0) {
			range = raw.slice(0, slash);
			const stepText = raw.slice(slash + 1);
			if (!/^\d+$/.test(stepText) || Number(stepText) <= 0) throw new ScheduleError(`bad step in ${what}: ${raw}`);
			step = Number(stepText);
		}
		const dash = range.indexOf("-");
		let from: number;
		let to: number;
		if (range === "*") {
			from = min;
			to = max;
		} else if (dash >= 0) {
			from = parseCronValue(range.slice(0, dash), names, what);
			to = parseCronValue(range.slice(dash + 1), names, what);
			if (from > to) throw new ScheduleError(`backwards range in ${what}: ${range}`);
		} else {
			from = parseCronValue(range, names, what);
			to = from;
			if (slash >= 0) {
				_star = false;
				to = max;
			}
		}
		if (from < min || to > max) throw new ScheduleError(`${what} out of range: ${raw}`);
		for (let n = from; n <= to; n += step) allowed.add(n);
	}
	if (allowed.size === 0) throw new ScheduleError(`${what} matches nothing`);
	return allowed;
}

function parseCronValue(text: string, names: readonly string[] | undefined, what: string): number {
	const upper = text.toUpperCase();
	if (names !== undefined) {
		const index = names.indexOf(upper);
		if (index >= 0) return what === "month" ? index + 1 : index;
	}
	if (!/^\d+$/.test(text)) throw new ScheduleError(`bad ${what} value: ${text}`);
	return Number(text);
}

/** Parse a five-field cron expression (or a standard @preset). */
export function parseCron(expression: string): CronSpec {
	const trimmed = expression.trim();
	const expanded = CRON_PRESETS[trimmed.toLowerCase()] ?? trimmed;
	const fields = expanded.split(/\s+/);
	if (fields.length !== 5)
		throw new ScheduleError("cron needs five fields: minute hour day-of-month month day-of-week");
	const [min, hour, dom, month, dow] = fields as [string, string, string, string, string];
	return {
		minute: parseCronField(min, 0, 59, undefined, "minute"),
		hour: parseCronField(hour, 0, 23, undefined, "hour"),
		dom: parseCronField(dom, 1, 31, undefined, "day-of-month"),
		month: parseCronField(month, 1, 12, NAMES_MONTH, "month"),
		dow: parseCronField(dow, 0, 7, NAMES_DAY, "day-of-week"),
		domStar: dom === "*",
		dowStar: dow === "*",
	};
}

/** Whether cron `spec` matches local date/time; day-of-week 7 is Sunday. */
function _cronMatches(spec: CronSpec, p: LocalParts, dow: number): boolean {
	if (!spec.month.has(p.month) || !spec.hour.has(p.hour) || !spec.minute.has(p.minute)) return false;
	const domOk = spec.dom.has(p.day);
	const dowOk = spec.dow.has(dow % 7);
	if (spec.domStar && spec.dowStar) return true;
	if (spec.domStar) return dowOk;
	if (spec.dowStar) return domOk;
	return domOk || dowOk;
}

/** Day-of-week of a local calendar date (0 Sunday … 6 Saturday). */
function _weekdayOf(y: number, m: number, d: number): number {
	return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Next epoch ms strictly after `fromMs` for `rule`, or `null` when a one-off has passed. */
export function nextAfter(rule: ScheduleRule, fromMs: number, computerZone = "UTC"): number | null {
	switch (rule.kind) {
		case "once": {
			const at = Date.parse(rule.at);
			if (Number.isNaN(at)) throw new ScheduleError(`invalid date-time: ${rule.at}`);
			return at > fromMs ? at : null;
		}
		case "interval": {
			if (rule.minutes < 5) throw new ScheduleError("interval must be at least 5 minutes");
			return fromMs + rule.minutes * 60_000;
		}
		case "fixed": {
			const zone = rule.timeZone || computerZone;
			validateZone(zone);
			const { hour, minute } = parseTimeOfDay(rule.time);
			const days = rule.days.length === 0 ? undefined : new Set(rule.days);
			const start = localParts(fromMs, zone);
			for (let dayOffset = 0; dayOffset < 750; dayOffset += 1) {
				const date = new Date(Date.UTC(start.year, start.month - 1, start.day + dayOffset));
				const y = date.getUTCFullYear();
				const m = date.getUTCMonth() + 1;
				const d = date.getUTCDate();
				if (days !== undefined && !days.has(date.getUTCDay())) continue;
				const at = zonedToUtc(y, m, d, hour, minute, zone);
				if (at > fromMs) return at;
			}
			throw new ScheduleError("schedule has no future run in the next two years");
		}
		case "cron": {
			const zone = rule.timeZone || computerZone;
			validateZone(zone);
			const spec = parseCron(rule.expression);
			const hours = [...spec.hour].sort((a, b) => a - b);
			const minutes = [...spec.minute].sort((a, b) => a - b);
			const start = localParts(fromMs, zone);
			let checked = 0;
			for (let dayOffset = 0; dayOffset < 750; dayOffset += 1) {
				const date = new Date(Date.UTC(start.year, start.month - 1, start.day + dayOffset));
				const y = date.getUTCFullYear();
				const m = date.getUTCMonth() + 1;
				const d = date.getUTCDate();
				const dow = date.getUTCDay();
				if (!spec.month.has(m)) continue;
				if (!spec.dom.has(d) && spec.domStar === false && !spec.dow.has(dow) && spec.dowStar === false) {
					// handled by cronMatches below; keep date checks fast
				}
				if (!cronMatchesDate(spec, m, d, dow)) continue;
				for (const h of hours) {
					for (const min of minutes) {
						const at = zonedToUtc(y, m, d, h, min, zone);
						checked += 1;
						if (at > fromMs) return at;
						if (checked > 500_000) throw new ScheduleError("cron expression is too sparse to evaluate");
					}
				}
			}
			throw new ScheduleError("cron expression has no future run in the next two years");
		}
	}
}

function cronMatchesDate(spec: CronSpec, month: number, day: number, dow: number): boolean {
	if (!spec.month.has(month)) return false;
	const domOk = spec.dom.has(day);
	const dowOk = spec.dow.has(dow % 7);
	if (spec.domStar && spec.dowStar) return true;
	if (spec.domStar) return dowOk;
	if (spec.dowStar) return domOk;
	return domOk || dowOk;
}

/** Up to `count` next times after `fromMs` for `rule`, in ascending order. */
export function nextTimes(rule: ScheduleRule, fromMs: number, count: number, computerZone = "UTC"): number[] {
	const out: number[] = [];
	let cursor = fromMs;
	for (let i = 0; i < count; i += 1) {
		const next = nextAfter(rule, cursor, computerZone);
		if (next === null) break;
		out.push(next);
		cursor = next;
	}
	return out;
}

/** The zone a rule's wall times are shown in: fixed/cron's own zone, otherwise the computer's. */
export function zoneOfTrigger(trigger: TriggerLike, computerZone: string): string {
	if (trigger.kind === "schedule" && (trigger.rule.kind === "fixed" || trigger.rule.kind === "cron"))
		return trigger.rule.timeZone;
	return computerZone;
}

type TriggerLike = { readonly kind: "schedule"; readonly rule: ScheduleRule } | { readonly kind: "webhook" };

/** Validate a trigger's schedule syntax before saving. */
export function validateRule(rule: ScheduleRule): void {
	switch (rule.kind) {
		case "once": {
			const at = Date.parse(rule.at);
			if (Number.isNaN(at)) throw new ScheduleError(`invalid date-time: ${rule.at}`);
			return;
		}
		case "interval":
			if (rule.minutes < 5) throw new ScheduleError("interval must be at least 5 minutes");
			return;
		case "fixed":
			validateZone(rule.timeZone);
			parseTimeOfDay(rule.time);
			for (const day of rule.days) if (day < 0 || day > 6) throw new ScheduleError("weekday must be 0–6");
			return;
		case "cron":
			validateZone(rule.timeZone);
			parseCron(rule.expression);
			return;
	}
}

/** A human summary of a trigger for lists and agents. */
export function describeTrigger(trigger: TriggerLike, computerZone: string): string {
	if (trigger.kind === "webhook") return "On webhook";
	const { rule } = trigger;
	switch (rule.kind) {
		case "once": {
			const time = Date.parse(rule.at);
			return Number.isNaN(time) ? "Once (invalid time)" : `Once at ${new Date(time).toISOString()}`;
		}
		case "interval":
			return rule.minutes % 60 === 0 ? `Every ${rule.minutes / 60}h` : `Every ${rule.minutes}m`;
		case "fixed": {
			const zone = rule.timeZone || computerZone;
			const label = daySummary(rule.days);
			return `${label} at ${rule.time} (${zone})`;
		}
		case "cron":
			return `Cron ${rule.expression} (${rule.timeZone || computerZone})`;
	}
}

function daySummary(days: readonly number[]): string {
	if (days.length === 0 || days.length === 7) return "Every day";
	const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
	if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))) return "Weekdays";
	return days
		.slice()
		.sort((a, b) => a - b)
		.map((d) => names[d] ?? "?")
		.join(", ");
}

/** The zone to store for a trigger; a once time keeps the computer's zone for display. */
export function triggerTimeZone(trigger: TriggerLike, computerZone: string): string {
	if (trigger.kind === "schedule" && (trigger.rule.kind === "fixed" || trigger.rule.kind === "cron"))
		return trigger.rule.timeZone;
	return computerZone;
}

/** Validate the current timezone name and return it. */
export function checkedZone(timeZone: string): string {
	validateZone(timeZone);
	return timeZone;
}

/** Convert a local date/time to the timestamp of the first occurrence; exported for tests/UI. */
export { zonedToUtc as localToUtc };
