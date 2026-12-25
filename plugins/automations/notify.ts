// Best-effort desktop failure notices on the machine Pi runs on: macOS Notification Center or Linux notify-send, never
// on the web page and never blocking a run. Automation runs/settle loops must not fail because no notifier exists.

import { spawn } from "node:child_process";

function quote(text: string): string {
	return text
		.replace(/\\/g, "\\\\")
		.replace(/"/g, '\\"')
		.replace(/[\r\n]+/g, " ");
}

/** Shows a desktop notice for a failed run; a no-op when `AUTOMATIONS_NOTIFY=0` or the platform has no notifier. */
export function notifyFailure(name: string, paused: boolean, detail: string): void {
	if (process.env.AUTOMATIONS_NOTIFY === "0") return;
	const label = name.trim() === "" ? "Automation" : name.trim();
	const title = paused ? `Automation paused: ${label}` : `Automation failed: ${label}`;
	const body = (detail.trim() === "" ? "A run failed." : detail.trim()).slice(0, 300);
	try {
		if (process.platform === "darwin") {
			spawn("osascript", ["-e", `display notification "${quote(body)}" with title "${quote(title)}"`], {
				detached: true,
				stdio: "ignore",
			}).unref();
		} else if (process.platform === "linux") {
			spawn("notify-send", [title, body], { detached: true, stdio: "ignore" }).unref();
		}
	} catch {
		// Notification is a convenience; a failed spawn never fails a run.
	}
}
