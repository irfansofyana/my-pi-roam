// The time zone the server's computer is in, used when a rule doesn't name one.

/** The computer's current IANA zone; tests may set AUTOMATIONS_TIME_ZONE. */
export function computerZone(): string {
	return process.env.AUTOMATIONS_TIME_ZONE || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}
