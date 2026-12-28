// The clock a page reads when a card's state depends on the time: a working card goes quiet with no data change, so a
// view that only redraws on data would never say so.

import { useEffect, useState } from "react";

/** The current time, moving every `ms` while the view is mounted. */
export function useNow(ms = 30_000): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), ms);
		return () => clearInterval(timer);
	}, [ms]);
	return now;
}
