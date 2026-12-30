// The automation's page and the app's list in a real browser on a real Pi: edits are kept until saved or discarded, a
// wrong field says so where it is, a session is picked by name, and Pi itself has one pause switch.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { fireEvent, waitFor } from "@testing-library/dom";
import {
	AutomationKind,
	AutomationView,
	DEFAULT_TARGET,
	FIRST_LIMITS,
	type Settings,
	type SettingsChange,
} from "../contract.ts";
import { AutomationsPage } from "../page.tsx";

const SETTINGS: Settings = {
	description: "Every morning",
	trigger: { kind: "schedule", rule: { kind: "fixed", time: "09:00", days: [1], timeZone: "Asia/Jakarta" } },
	prompt: "Check the deploy",
	target: DEFAULT_TARGET,
	limits: FIRST_LIMITS,
};

type Input = HTMLInputElement & HTMLSelectElement;

const field = (name: string) => document.querySelector<Input>(`[data-automation-field="${name}"]`);
const button = (name: string) => document.querySelector<HTMLButtonElement>(`[data-automation-${name}]`);
const said = () => document.querySelector("[data-automation-save-state]")?.textContent ?? "";
const wrong = () => document.querySelector("[data-automation-problem]")?.textContent ?? "";
const off = (name: string) => button(name)?.matches(":disabled, [aria-disabled=true]") === true;
const put = (name: string, value: string) => fireEvent.change(field(name)!, { target: { value } });

const changes = (page: ComponentPage) =>
	page.calls.log.filter((call) => call.method === "change").map((call) => call.args[0] as SettingsChange);

async function automation() {
	const page = await componentPage({ as: "owner" });
	const thing = await page.make(AutomationKind, { name: "Deploy check", input: { settings: SETTINGS } });
	const open = async () => {
		page.show(thing, AutomationView);
		await waitFor(() => assert.ok(field("prompt") !== null));
	};
	await open();
	/** Someone else's save of the same automation. */
	const theirs = (change: SettingsChange) =>
		page.host.root(async (root) => {
			const held = await root.get(AutomationKind.contract, { workspace: page.team, thing });
			try {
				await held.change!(change, root);
			} finally {
				held.release();
			}
		}, context);
	return { page, thing, open, theirs };
}

describe("an automation's page", () => {
	it("keeps unsaved edits when left, saves only them, and says it did", async () => {
		const { page, open } = await automation();
		assert.ok(off("save"), "nothing to save yet");
		put("prompt", "Check the deploy and the queue");
		await waitFor(() => assert.match(said(), /Unsaved changes/));

		page.render(<p>Elsewhere</p>);
		await page.screen.findByText("Elsewhere");
		await open();
		assert.equal(field("prompt")!.value, "Check the deploy and the queue");
		assert.match(said(), /Unsaved changes/);

		await page.user.click(button("save")!);
		await waitFor(() => assert.equal(said(), "Saved"));
		assert.deepEqual(changes(page), [{ prompt: "Check the deploy and the queue" }]);
		assert.ok(off("save"));
		assert.equal(button("discard"), null);
	});

	it("keeps what someone else saved meanwhile in the same part of the settings", async () => {
		const { page, theirs } = await automation();
		put("tools", "read");
		await waitFor(() => assert.match(said(), /Unsaved changes/));
		await theirs({ target: { ...DEFAULT_TARGET, title: "Theirs", delivery: "steer" }, prompt: "Their prompt" });
		await waitFor(() => assert.equal(field("prompt")!.value, "Their prompt"));
		assert.equal(field("title")!.value, "Theirs");
		assert.equal(field("tools")!.value, "read");
		await page.user.click(button("save")!);
		await waitFor(() => assert.equal(said(), "Saved"));
		assert.deepEqual(changes(page), [
			{ target: { ...DEFAULT_TARGET, title: "Theirs", delivery: "steer", tools: "read" } },
		]);
	});

	it("discards edits, back to what is saved", async () => {
		const { page } = await automation();
		put("prompt", "Something else");
		await waitFor(() => assert.ok(button("discard") !== null));
		await page.user.click(button("discard")!);
		await waitFor(() => assert.equal(field("prompt")!.value, "Check the deploy"));
		assert.equal(said(), "");
	});

	it("says what is wrong under its field, and Save goes there without asking the server", async () => {
		const { page } = await automation();
		put("time", "");
		await waitFor(() => assert.equal(wrong(), "Pick a time."));
		await page.user.click(button("save")!);
		await waitFor(() => assert.equal(document.activeElement, field("time")));
		assert.deepEqual(changes(page), []);
		put("time", "10:30");
		await waitFor(() => assert.equal(wrong(), ""));
	});

	it("shows a setting only where it applies", async () => {
		await automation();
		assert.ok(field("catch-up") !== null && field("title") !== null && field("guardrail") !== null);
		assert.ok(field("per-hour") === null && field("delivery") === null && field("session") === null);
		put("target-mode", "existing_session");
		put("tools", "read");
		await waitFor(() => assert.ok(field("delivery") !== null && field("session") !== null));
		assert.ok(field("title") === null && field("guardrail") === null);
		put("trigger-kind", "webhook");
		await waitFor(() => assert.ok(field("per-hour") !== null));
		assert.equal(field("catch-up"), null);
	});

	it("picks the session to wake by its name", async () => {
		const { page } = await automation();
		const by = { kind: "person", person: page.person } as const;
		const made = { kind: SessionWorkspace.name, name: "Fix the header", workspace: page.team, input: {}, by };
		const session: WorkspaceId = await page.things.makeWorkspace(made);
		put("target-mode", "existing_session");
		await waitFor(() => assert.equal(wrong(), "Pick the session to send it to."));
		const option = await page.screen.findByRole<HTMLOptionElement>("option", { name: /^Fix the header · / });
		put("session", option.value);
		await waitFor(() => assert.equal(wrong(), ""));
		await page.user.click(button("save")!);
		await waitFor(() => assert.equal(said(), "Saved"));
		assert.equal(changes(page)[0]?.target?.session, session as string);
	});
});

describe("the Automations app", () => {
	const row = (workspace: WorkspaceId) =>
		({ workspace, kind: "pi", name: "Pi", present: true, opensWith: null }) as never;
	const pauses = () => document.querySelectorAll("[data-automations-pause], [data-automations-place-pause]");

	it("opens the automation its address names, with a way back to the list", async () => {
		const { page, thing } = await automation();
		const focus = { kind: "thing", workspace: page.team, thing } as const;
		const path = [row(page.pi), row(page.team)];
		const show = (at: typeof focus | null) =>
			page.render(<AutomationsPage focus={at} path={path} root={null} route={{} as never} />);
		show(null);
		const link = await waitFor(() => {
			const found = page.screen.getByRole<HTMLAnchorElement>("link", { name: /Deploy check/ });
			assert.ok(found.href.includes(thing));
			return found;
		});
		assert.ok(link !== null && field("prompt") === null);
		show(focus);
		await waitFor(() => assert.equal(field("prompt")?.value, "Check the deploy"));
		assert.equal(document.querySelector("[data-automations-page]"), null);
		await page.user.click(await page.screen.findByRole("button", { name: "All automations" }));
		await waitFor(() => assert.match(page.moves.at(-1)?.to ?? "", /app=automations\.app/));
		assert.ok(!page.moves.at(-1)!.to.includes(thing));
	});

	it("has one pause switch at Pi itself, and the place's own below it", async () => {
		const page = await componentPage({ as: "owner" });
		const path = [row(page.pi), row(page.team)];
		page.render(<AutomationsPage focus={null} path={path.slice(0, 1)} root={page.pi} route={{} as never} />);
		await waitFor(() => assert.ok(document.querySelector("[data-automations-pause]") !== null));
		await page.loaded();
		assert.equal(pauses().length, 1);
		page.render(<AutomationsPage focus={null} path={path} root={page.team} route={{} as never} />);
		await waitFor(() => assert.equal(pauses().length, 2));
	});
});
