// What an automation run may call: the read-only allowlist, and the destructive-call classifier used by the `standard`
// policy's gate. This is plugin-level policy, not an OS sandbox; shell obfuscation and external APIs can evade it.

import { agentTool } from "@earendil-works/pi-roam/v1";
import { AutomationToolsKind } from "./contract.ts";

/** Tools that plainly only read. Anything not named is refused under `read`. */
const READS: ReadonlySet<string> = new Set([
	"read",
	"codemode",
	"pi__docs__tools__list",
	"pi__docs__tools__read",
	"pi__context__tools__search",
	"pi__context__tools__read",
	"pi__markdown_documents__document__read",
	"pi__html_widgets__widget__read",
	"pi__html_widgets__widget__state",
	"pi__canvas__board__read",
	"pi__canvas__board__view",
	"pi__sessions__session__config",
	"pi__things__workspace__things",
	"pi__things__workspace__workspaces",
	agentTool(AutomationToolsKind.name, "list"),
	agentTool(AutomationToolsKind.name, "read"),
	agentTool(AutomationToolsKind.name, "runs"),
	agentTool(AutomationToolsKind.name, "times"),
]);

/** Whether `name` is on the read-only allowlist. */
export function readsOnly(name: string): boolean {
	return READS.has(name);
}

/** A tool call as `beforeTool` sees it. */
export type SeenCall = { readonly name: string; readonly arguments?: unknown };

const DESTRUCTIVE_BASH: readonly { readonly why: string; readonly pattern: RegExp }[] = [
	{ why: "recursive delete", pattern: /\brm\s+(-[a-zA-Z]*[rf]|--recursive|--force)/i },
	{ why: "directory delete", pattern: /\brmdir\b/i },
	{ why: "find delete", pattern: /\bfind\b[^\n]*-delete\b/i },
	{ why: "git clean", pattern: /\bgit\s+clean\b[^\n]*-[a-zA-Z]*[fdx]/i },
	{ why: "git reset --hard", pattern: /\bgit\s+reset\s+--hard\b/i },
	{ why: "force push", pattern: /\bgit\s+push\b[^\n]*(\s--force\b|\s-f\b|\s--force-with-lease\b)/i },
	{ why: "remote branch delete", pattern: /\bgit\s+push\b[^\n]*(\s--delete\b|\s:\S+)/i },
	{ why: "branch force delete", pattern: /\bgit\s+branch\b[^\n]*\s-D\b/i },
	{ why: "tag delete", pattern: /\bgit\s+tag\b[^\n]*\s-d\b/i },
	{ why: "PR merge or close", pattern: /\bgh\s+pr\s+(merge|close)\b/i },
	{ why: "destructive database query", pattern: /\b(drop|truncate)\s+(table|database|schema)\b/i },
	{ why: "delete rows", pattern: /\bdelete\s+from\b/i },
	{ why: "privilege escalation", pattern: /\bsudo\b/i },
	{ why: "kill process", pattern: /\b(kill|pkill|killall)\b/i },
	{ why: "power control", pattern: /\b(shutdown|reboot|poweroff|halt)\b/i },
	{ why: "raw disk write", pattern: /\bdd\b[^\n]*\bof=/i },
	{ why: "filesystem format", pattern: /\b(mkfs|fdisk|parted)\b/i },
	{ why: "package publish", pattern: /\b(npm|pnpm|yarn)\s+publish\b/i },
	{ why: "deploy", pattern: /\b(vercel|netlify|fly|flyctl|wrangler)\s+deploy\b/i },
	{ why: "kubernetes destructive", pattern: /\bkubectl\s+(delete|drain|cordon)\b/i },
];

/** Specifically named destructive tools (the built-in remove tool and similar). */
function destructiveTool(name: string): string | undefined {
	if (/^pi__things__workspace__remove$/.test(name)) return "removes a thing for good";
	if (/(?:__|\.)?(?:remove|delete|destroy|drop|purge)$/i.test(name)) return "destructive tool";
	return undefined;
}

/** Why `call` counts as destructive, and a bounded summary for the person asked; `null` when it may pass. */
export function destructiveOf(call: SeenCall): { readonly why: string; readonly summary: string } | null {
	const named = destructiveTool(call.name);
	if (named !== undefined) return { why: named, summary: describeCall(call) };
	if (call.name === "bash") {
		const args = asRecord(call.arguments);
		const command = typeof args?.command === "string" ? args.command : "";
		const hit = DESTRUCTIVE_BASH.find((rule) => rule.pattern.test(command));
		if (hit !== undefined) return { why: hit.why, summary: `bash: ${clip(command, 1_200)}` };
	}
	return null;
}

/** A short display of a call, capped. */
export function describeCall(call: SeenCall): string {
	let args = "";
	try {
		args = JSON.stringify(call.arguments ?? {});
	} catch {
		args = "(unprintable arguments)";
	}
	return `${call.name}: ${clip(args, 1_400)}`;
}

function clip(text: string, max: number): string {
	const flat = text.replaceAll(/\s+/g, " ").trim();
	return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}
