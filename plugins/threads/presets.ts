// When a snooze can end: the quick choices, the spans and the custom date, all in the person's local time.
// Pure functions of the clock, so the rules are one test (`test/grouping.test.ts`).

/** Far enough away that only the person wakes it (T3 Code's own value). */
export const INDEFINITE = Date.UTC(9999, 11, 31, 23, 59, 59);

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

/** The most hours and days the snooze sheet offers as spans. */
export const MAX_HOURS = 24;
export const MAX_DAYS = 14;

/** The quick choices' ids. */
export type QuickId = "halfHour" | "hour" | "tomorrow" | "nextMonday" | "indefinite";

/** One quick choice and when it ends if chosen at `now`. */
export type QuickChoice = { readonly id: QuickId; readonly until: number };

/** The local time `hours`:`minutes` on the day `day` falls on. */
function at(day: Date, hours: number, minutes = 0): number {
	const date = new Date(day.getTime());
	date.setHours(hours, minutes, 0, 0);
	return date.getTime();
}

/** Tomorrow at 9:00 in the person's local time. */
export function tomorrowAtNine(now: number): number {
	const day = new Date(now);
	day.setDate(day.getDate() + 1);
	return at(day, 9);
}

/** Next Monday at 9:00 in the person's local time (never today, even on a Monday morning). */
export function nextMondayAtNine(now: number): number {
	const day = new Date(now);
	const ahead = (8 - day.getDay()) % 7 || 7;
	day.setDate(day.getDate() + ahead);
	return at(day, 9);
}

/** The quick choices at `now`: half an hour, an hour, tomorrow 9:00, next Monday 9:00, indefinitely; a time an earlier one already gives is left out. */
export function quickChoices(now: number): readonly QuickChoice[] {
	const all: readonly QuickChoice[] = [
		{ id: "halfHour", until: now + 30 * MINUTE },
		{ id: "hour", until: now + HOUR },
		{ id: "tomorrow", until: tomorrowAtNine(now) },
		{ id: "nextMonday", until: nextMondayAtNine(now) },
		{ id: "indefinite", until: INDEFINITE },
	];
	return all.filter((choice, index) => all.findIndex((other) => other.until === choice.until) === index);
}

/** `count` hours from the moment pressed. */
export function inHours(count: number): number {
	return Date.now() + count * HOUR;
}

/** The same time of day, `count` days from the moment pressed. */
export function inDays(count: number): number {
	const date = new Date();
	date.setDate(date.getDate() + count);
	return date.getTime();
}

/** `until` as a `datetime-local` field's value (local time, no zone). */
export function fieldValue(until: number): string {
	const date = new Date(until);
	const two = (part: number) => String(part).padStart(2, "0");
	const day = [String(date.getFullYear()), two(date.getMonth() + 1), two(date.getDate())].join("-");
	return `${day}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** The time a `datetime-local` field's value names; `undefined` when it is not one. */
export function fieldTime(value: string): number | undefined {
	if (value === "") return undefined;
	const time = new Date(value).getTime();
	return Number.isFinite(time) ? time : undefined;
}

const CLOCK: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

/** `until` as the person reads it: the time alone today, else with its day; nothing for an indefinite snooze. */
export function wakeLabel(until: number, now: number, language?: string): string | undefined {
	if (until >= INDEFINITE) return undefined;
	const date = new Date(until);
	if (date.toDateString() === new Date(now).toDateString()) return date.toLocaleTimeString(language, CLOCK);
	const soon = until - now < 6 * 24 * HOUR;
	const day = soon ? ({ weekday: "short" } as const) : ({ month: "short", day: "numeric" } as const);
	return date.toLocaleString(language, { ...day, ...CLOCK });
}
