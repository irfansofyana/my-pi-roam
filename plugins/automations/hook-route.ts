// The webhook route: `POST /x/automations/hook/<automation>`. A refused call always answers 401, whether the
// automation exists, is off or the secret is wrong; a proven call learns 404/413/429/503/200/202.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { type Ctx, contribute, type FacetHost, type PiRoamPrincipal, reportError } from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import type { AutomationId } from "./contract.ts";
import type { StoredAutomation } from "./own.ts";
import { HOOK_BASE } from "./own.ts";
import { automationsPlugin } from "./plugin.ts";
import { lookup } from "./prompt.ts";
import { AutomationStore } from "./store.ts";

const BODY_MAX = 1024 * 1024;
const EVENT_CHARS = 12_000;
const SEEN_LIMIT = 10;

/** Serves the webhook route on `host`. */
export function serveHooks(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, automationsPlugin.id("hooks"), (self) => {
		const store = self.get(AutomationStore, {});
		const secrets = self.get(Secrets, {});
		const runtime = self.registry(ServerRuntime);
		const rejects = new Map<AutomationId, number[]>();

		const hook = async (request: HttpRequest, ctx: Ctx<PiRoamPrincipal>): Promise<HttpResponse> => {
			let body: Buffer;
			try {
				body = await wholeBody(request);
			} catch (error) {
				const status = (error as { status?: number }).status;
				return answer(status === 413 ? 413 : 400, { error: status === 413 ? "body too large" : "bad body" });
			}
			const automation = request.params.automation as AutomationId | undefined;
			const result = await runtime.value.host.root(async (root) => {
				const row = automation === undefined ? null : await store.get({ automation }, root);
				if (row === null || row.settings.trigger.kind !== "webhook") return { status: 401 as const };
				const trigger = row.settings.trigger;
				const ok = await verify({
					row,
					trigger,
					body,
					request,
					secrets: secrets as never,
					thing: automation!,
					root,
				});
				if (!ok) {
					if (automation !== undefined) {
						const list = rejects.get(automation) ?? [];
						const cutoff = Date.now() - 60_000;
						const recent = list.filter((at) => at > cutoff);
						if (recent.length < SEEN_LIMIT) {
							recent.push(Date.now());
							rejects.set(automation, recent);
						}
					}
					return { status: 401 as const };
				}
				const parsed = parseBody(body);
				const headers = lowerHeaders(request.headers);
				const query = Object.fromEntries(request.query.entries());
				const data = { ...(isObject(parsed) ? parsed : {}), body: parsed, headers, query };
				const eventType =
					headers["x-github-event"] ??
					headers["x-event-type"] ??
					textOf(lookup(data, "type")) ??
					textOf(lookup(data, "event"));
				if (!filtersPass(trigger.filters, data))
					return { status: 202 as const, value: { accepted: false, filtered: true } };
				const dedupeKey = trigger.dedupeKey === undefined ? undefined : renderKey(trigger.dedupeKey, data);
				const coalesceKey = trigger.coalesceKey === undefined ? undefined : renderKey(trigger.coalesceKey, data);
				const eventId =
					headers["x-github-delivery"] ??
					headers["webhook-id"] ??
					headers["x-delivery-id"] ??
					headers["idempotency-key"] ??
					createHash("sha256").update(body).digest("hex");
				const summaryParts = [eventType, headers["x-github-action"] ?? textOf(lookup(data, "action"))].filter(
					(value): value is string => value !== undefined && value !== "",
				);
				const summary = summaryParts.length === 0 ? "Webhook event" : summaryParts.join(" · ");
				void EVENT_CHARS;
				return store
					.startWebhook(
						{
							automation: automation!,
							eventId,
							...(eventType === undefined ? {} : { eventType }),
							data: JSON.stringify(data),
							summary: summary.slice(0, 200),
							bytes: body.length,
							receivedAt: Date.now() as never,
							...(dedupeKey === undefined || dedupeKey === "" ? {} : { dedupeKey }),
							...(coalesceKey === undefined || coalesceKey === "" ? {} : { coalesceKey }),
						},
						root,
					)
					.then((answer) => {
						switch (answer.kind) {
							case "started":
								return { status: 202 as const, value: { accepted: true, run: answer.run?.run ?? "" } };
							case "coalesced":
								return { status: 202 as const, value: { accepted: true, coalesced: true } };
							case "duplicate":
								return { status: 200 as const, value: { accepted: false, duplicate: true } };
							case "paused":
								return { status: 503 as const, retryAfter: "60", value: { accepted: false, reason: "paused" } };
							case "off":
								return { status: 404 as const, value: { error: "off" } };
							case "rate":
								return { status: 429 as const, retryAfter: "60", value: { accepted: false, reason: "rate" } };
							case "gone":
								return { status: 401 as const };
							default:
								return { status: 202 as const, value: { accepted: false, filtered: true } };
						}
					});
			}, ctx);
			const outcome = result as { status: number; value?: Record<string, unknown>; retryAfter?: string };
			if (outcome.status === 401) return answer(401, { error: "unauthorized" });
			return answer(outcome.status, outcome.value ?? {}, outcome.retryAfter);
		};

		self.contribute(Http, {
			routes: {
				[`POST ${HOOK_BASE}/:automation`]: {
					crossSite: true,
					handler: async (request, ctx) => {
						try {
							return await hook(request, ctx as Ctx<PiRoamPrincipal>);
						} catch (error) {
							if (typeof (error as { status?: unknown } | null)?.status === "number") throw error;
							reportError("automations: a webhook call failed", error, ctx);
							return answer(500, { error: "internal" });
						}
					},
				},
			},
		});
	});
}

/** The body as received, whole; `HttpFailure` past `BODY_MAX`. */
async function wholeBody(request: HttpRequest): Promise<Buffer> {
	const chunks: Uint8Array[] = [];
	for await (const chunk of request.body(BODY_MAX)) chunks.push(chunk);
	return Buffer.concat(chunks);
}

function answer(
	status: number,
	value: Record<string, unknown>,
	retryAfter?: string,
	headers?: Record<string, string>,
): HttpResponse {
	return {
		kind: "json",
		status,
		value: value as never,
		headers: {
			"cache-control": "no-store",
			...(retryAfter === undefined ? {} : { "retry-after": retryAfter }),
			...(headers ?? {}),
		},
	};
}

function lowerHeaders(headers: Headers): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [key, value] of headers.entries()) out[key.toLowerCase()] = value;
	return out;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseBody(body: Buffer): unknown {
	const text = body.toString("utf8");
	if (text.trim() === "") return {};
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

function textOf(value: unknown): string | undefined {
	return typeof value === "string" ? value : undefined;
}

function constantEqual(a: string, b: string): boolean {
	const left = Buffer.from(a);
	const right = Buffer.from(b);
	if (left.length !== right.length) return false;
	return timingSafeEqual(left, right);
}

async function verify(input: {
	row: StoredAutomation;
	trigger: Extract<StoredAutomation["settings"]["trigger"], { kind: "webhook" }>;
	body: Buffer;
	request: HttpRequest;
	secrets: never;
	thing: AutomationId;
	root: Ctx<PiRoamPrincipal>;
}): Promise<boolean> {
	const { row, trigger, body, request, secrets, thing, root } = input;
	const headers = lowerHeaders(request.headers);
	if (trigger.auth === "none") {
		const address = request.remoteAddress;
		return (
			request.provenance.kind === "local" && (address === undefined || address === "127.0.0.1" || address === "::1")
		);
	}
	if (row.secret === "") return false;
	let secret = "";
	try {
		secret = await withSecret(
			secrets as never,
			{ thing: thing as never, token: row.secret },
			(bytes) => new TextDecoder().decode(bytes),
			root,
		);
	} catch {
		return false;
	}
	if (secret === "") return false;
	if (trigger.auth === "token") {
		const auth = headers.authorization ?? "";
		const token = auth.startsWith("Bearer ") ? auth.slice(7) : (headers["x-trigger-token"] ?? "");
		return constantEqual(token, secret);
	}
	if (trigger.auth === "hmac-sha256") {
		const header = headers["x-hub-signature-256"] ?? "";
		const expected = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
		return constantEqual(header, expected);
	}
	// standard-webhooks
	const id = headers["webhook-id"];
	const timestamp = headers["webhook-timestamp"];
	const signatures = headers["webhook-signature"];
	if (id === undefined || timestamp === undefined || signatures === undefined) return false;
	const seconds = Number(timestamp);
	if (!Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) return false;
	const raw = secret.startsWith("whsec_") ? Buffer.from(secret.slice(6), "base64") : Buffer.from(secret);
	const expected = createHmac("sha256", raw)
		.update(`${id}.${timestamp}.${body.toString("utf8")}`)
		.digest("base64");
	return signatures.split(" ").some((part) => {
		const [version, value] = part.split(",");
		return version === "v1" && value !== undefined && constantEqual(value, expected);
	});
}

function filtersPass(
	filters: readonly { path: string; equals?: string; in?: readonly string[] }[],
	data: unknown,
): boolean {
	for (const filter of filters) {
		const value = lookup(data, filter.path);
		const text = typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value);
		if (filter.equals !== undefined && text !== filter.equals) return false;
		if (filter.in !== undefined && !filter.in.includes(text)) return false;
	}
	return true;
}

function renderKey(template: string, data: unknown): string {
	return template.replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_.-]*)\s*\}\}/g, (_whole, path: string) => {
		const value = lookup(data, path);
		return typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value);
	});
}
