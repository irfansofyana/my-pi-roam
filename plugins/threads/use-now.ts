// A clock for the rail that ticks again when the next snooze ends (`nextWake`), so a session leaves Snoozed by itself
// when its time is up.

import { useEffect, useState } from "react";

/** The current time, moving when `at` (the next wake, if any) arrives. */
export function useNow(at: number | undefined): number {
	const [now, setNow] = useState(() => Date.now());
	const wait = at === undefined ? undefined : Math.max(0, at - Date.now()) + 50;
	// `now` is a dependency so a clamped or early timer sets the next one.
	// biome-ignore lint/correctness/useExhaustiveDependencies: a tick of `now` re-arms the timer for `at`
	useEffect(() => {
		if (wait === undefined) return;
		const timer = setTimeout(() => setNow(Date.now()), Math.min(wait, 2_147_000_000));
		return () => clearTimeout(timer);
	}, [wait, now]);
	return now;
}
