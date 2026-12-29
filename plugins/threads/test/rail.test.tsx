// The Threads rail on page stand-ins: the tab with the coding app's real page around it, a session's two-line row,
// quick Snooze opening the sheet, Settle writing the person's filed marks, the Archived group, and pull request links.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { allow, BACKGROUND_CONTEXT as context, type EpochMs, MyMarks } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, targetPath } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor, within } from "@testing-library/dom";
import { ActiveSessions, Filed, type Pull, SessionPulls, SnoozedUntil, UnfiledSessions } from "../contract.ts";
import threadsWeb from "../web.tsx";

const pi = ids.workspace("pi");
const project = ids.workspace("shop");
const session = ids.workspace("s1");
const workingSession = ids.workspace("s2");
const archivedSession = ids.workspace("old");
const failedSession = ids.workspace("s3");
const chats = [1, 2, 3, 4, 5, 6].map((n) => ids.workspace(`chat${n}`));
const NOW = 1_800_000_000_000 as EpochMs;

const PULL_URL = "https://github.com/acme/shop/pull/42";
const PULL: Pull = {
	url: PULL_URL,
	repo: "acme/shop",
	number: 42,
	title: "Add a header",
	state: "open",
	syncedAt: 0 as EpochMs,
};

function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;
beforeEach(async () => {
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				archived: [
					{
						workspace: archivedSession,
						kind: SessionWorkspace.name,
						name: "Old task",
						parent: project,
						archivedAt: NOW,
					},
				],
				children: [
					...chats.map((workspace, i) => ({
						workspace,
						kind: SessionWorkspace.name,
						name: `Chat ${i + 1}`,
						facts: { touchedAt: (NOW - i) as EpochMs, attention: "none" as const },
					})),
					{
						workspace: project,
						kind: Project.name,
						name: "Shop",
						makes: [SessionWorkspace.name],
						children: [
							{
								workspace: session,
								kind: SessionWorkspace.name,
								name: "Fix the header",
								facts: { touchedAt: NOW, attention: "none" },
							},
							{
								workspace: workingSession,
								kind: SessionWorkspace.name,
								name: "Ship the footer",
								facts: { touchedAt: NOW, attention: "working" },
							},
							{
								workspace: failedSession,
								kind: SessionWorkspace.name,
								name: "Break the build",
								facts: { touchedAt: NOW, attention: "failed" },
							},
						],
					},
				],
			},
			workspaceKinds: [Project, SessionWorkspace],
			selections: [
				{ selection: UnfiledSessions, workspace: pi, rows: [session] },
				{ selection: ActiveSessions, workspace: pi, rows: [workingSession, failedSession] },
				{ selection: ActiveSessions, workspace: project, rows: [workingSession, failedSession] },
			],
			serve: [
				{
					serve: (host, calls) => {
						const pulls = standInValue({ rows: [PULL], moreAfter: false });
						host.serve(
							SessionPulls,
							({ session: asked }, _principal, _admitted, self) => ({
								pulls: pulls.watch(self),
								found: async () => null,
								refresh: async () => {
									calls.record({
										contract: SessionPulls.name,
										params: { session: asked },
										method: "refresh",
										args: {},
									});
									return null;
								},
							}),
							{ admit: (_params, _principal, self) => self.derive([], () => allow({})) },
						);
					},
				},
			],
			builtIns: [
				"things",
				"layout",
				"coding",
				"chrome",
				"preferences",
				"transcript",
				"sessions",
				"mentions",
				"commands",
				"environments",
				"files",
			],
			facets: [{ name: "threads", facet: threadsWeb }],
			address: targetPath([pi], { kind: "workspace", workspace: pi }, { kind: "app", app: CodingApp }),
		},
		context,
	);
	page.render(<Page />);
});
afterEach(() => page.close(context));

/** The marks the page set on a session, by mark name. */
function marksSet(): readonly { readonly mark: string; readonly value: unknown }[] {
	return page.log.calls
		.filter((call) => call.contract === MyMarks.name && call.method === "set")
		.map((call) => call.args as { readonly mark: string; readonly value: unknown });
}

describe("the Threads rail", () => {
	it("shows the session under Open with its second line, and Projects has the project tree", async () => {
		await page.screen.findByRole("tab", { name: "Threads" });
		await page.screen.findByRole("tab", { name: "Projects" });
		await page.screen.findByText("Fix the header");
		assert.ok(document.querySelector('[data-threads-group="open"]') !== null);
		assert.ok(document.querySelector(`[data-threads-row="${session}"]`) !== null);
		// What failed comes first, then the work under way, then the rest.
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-threads-group]")].map((group) => group.dataset.threadsGroup),
			["needs", "working", "open", "archived"],
		);
		assert.ok(document.querySelector(`[data-threads-group="needs"] [data-threads-row="${failedSession}"]`) !== null);
		// Zero-count groups are hidden.
		assert.equal(document.querySelector('[data-threads-group="pinned"]'), null);
		assert.equal(document.querySelector('[data-threads-group="snoozed"]'), null);
		assert.equal(document.querySelector('[data-threads-group="settled"]'), null);
		// Both views use the transcript's working comet, not the custom SessionMark ring.
		const workingRow = document.querySelector(
			`[data-threads-group="working"] [data-threads-row="${workingSession}"]`,
		);
		assert.ok(workingRow !== null);
		await waitFor(() => assert.ok(workingRow.querySelector("[data-threads-working] [data-working]") !== null));
		assert.equal(workingRow.querySelector("[data-threads-mark-ring]"), null);
		// The second line: the project's name.
		await waitFor(() => assert.ok(document.querySelector("[data-threads-project]")?.textContent?.includes("Shop")));
		// Open starts open and folds like every other group.
		const openFold = document.querySelector<HTMLButtonElement>('[data-threads-group="open"] button[aria-expanded]');
		assert.equal(openFold?.getAttribute("aria-expanded"), "true");
		await page.user.click(openFold!);
		await waitFor(() => assert.equal(document.querySelector(`[data-threads-row="${session}"]`), null));
		assert.equal(openFold?.getAttribute("aria-expanded"), "false");
		await page.user.click(openFold!);
		await page.screen.findByText("Fix the header");
		await page.user.click(page.screen.getByRole("tab", { name: "Projects" }));
		await waitFor(() => assert.ok(document.querySelector("[data-coding-places]") !== null));
		const projectFold = document.querySelector<HTMLButtonElement>(`[data-coding-fold="${project}"]`);
		assert.ok(projectFold !== null);
		assert.equal(projectFold.getAttribute("aria-expanded"), "false");
		// Folded, the project says the most pressing of what goes on in it; open, its sessions say it themselves.
		const said = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-threads-project-activity]");
			assert.ok(found !== null);
			return found;
		});
		assert.equal(said.textContent, "1 failed");
		assert.equal(said.title, "1 failed · 1 working");
		await page.user.click(projectFold);
		await waitFor(() => assert.equal(document.querySelector("[data-threads-project-activity]"), null));
		await waitFor(() => {
			const treeRow = document.querySelector(`[data-coding-item="${workingSession}"]`);
			assert.ok(treeRow !== null);
			assert.ok(treeRow.querySelector('[data-session-mark="working"] [data-working]') !== null);
		});
		assert.equal(document.querySelector("[data-threads-more]"), null);
		assert.deepEqual(page.errors, []);
	});

	it("has one search above the tabs, whichever shows", async () => {
		const searches = () => document.querySelectorAll("[data-threads-search-field]");
		const projects = await page.screen.findByRole("tab", { name: "Projects" });
		assert.equal(searches().length, 1);
		assert.ok(searches()[0]!.compareDocumentPosition(projects) & Node.DOCUMENT_POSITION_FOLLOWING);
		await page.user.click(projects);
		assert.equal(searches().length, 1);
	});

	it("groups the chats in no project under Recents, once each, and leaves the projects in the tree", async () => {
		await page.user.click(await page.screen.findByRole("tab", { name: "Projects" }));
		const recents = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-threads-recents]");
			assert.ok(found !== null);
			return found;
		});
		const listed = () =>
			[...recents.querySelectorAll<HTMLElement>("[data-threads-recent]")].map((row) => row.textContent);
		assert.equal(listed().length, 5);
		assert.ok(listed()[0]?.includes("Chat 1"));
		const tree = document.querySelector("[data-coding-places]");
		assert.ok(tree !== null);
		assert.ok(tree.querySelector(`[data-coding-item="${project}"]`) !== null);
		for (const chat of chats) assert.equal(tree.querySelector(`[data-coding-item="${chat}"]`), null);
		await page.user.click(within(recents).getByRole("button", { name: "Show 1 more" }));
		assert.equal(listed().length, 6);
		await page.user.click(within(recents).getByRole("button", { name: /Recents/ }));
		assert.equal(listed().length, 0);
		assert.deepEqual(page.errors, []);
	});

	it("Snooze opens the sheet and a chosen time files the session as snoozed", async () => {
		await page.screen.findByText("Fix the header");
		const row = document.querySelector(`[data-threads-row="${session}"]`)!;
		await page.user.click(await within(row as HTMLElement).findByRole("button", { name: "Snooze" }));
		await page.screen.findByText("Snooze Fix the header");
		await page.user.click(await page.screen.findByRole("button", { name: "1 hour" }));
		await waitFor(() => {
			const filed = marksSet().find((call) => call.mark === Filed.name);
			assert.equal(filed?.value, "snoozed");
		});
		await waitFor(() => {
			assert.equal(document.querySelector('[data-threads-group="snoozed"] [data-threads-count]')?.textContent, "1");
			assert.equal(document.querySelector(`[data-threads-group="open"] [data-threads-row="${session}"]`), null);
		});
		await waitFor(() => {
			const until = marksSet().find((call) => call.mark === SnoozedUntil.name);
			assert.equal(typeof until?.value, "number");
		});
		assert.deepEqual(page.errors, []);
	});

	it("Settle files the session as settled and takes it out of Open", async () => {
		await page.screen.findByText("Fix the header");
		const row = document.querySelector(`[data-threads-row="${session}"]`)!;
		await page.user.click(await within(row as HTMLElement).findByRole("button", { name: "Settle" }));
		await waitFor(() => {
			const filed = marksSet().find((call) => call.mark === Filed.name);
			assert.equal(filed?.value, "settled");
		});
		await waitFor(() => {
			assert.equal(document.querySelector('[data-threads-group="settled"] [data-threads-count]')?.textContent, "1");
			assert.equal(document.querySelector(`[data-threads-group="open"] [data-threads-row="${session}"]`), null);
		});
		assert.deepEqual(page.errors, []);
	});

	it("folds Archived open and a press restores and opens its session", async () => {
		await page.screen.findByText("Fix the header");
		await page.user.click(document.querySelector('[data-threads-group="archived"] button')!);
		await page.screen.findByText("Old task");
		await page.user.click(await page.screen.findByRole("button", { name: /Old task/ }));
		await waitFor(() => {
			const restored = page.log.calls.find(
				(call) =>
					call.method === "archiveWorkspace" &&
					(call.args as { workspace?: unknown }).workspace === archivedSession &&
					(call.args as { archived?: unknown }).archived === false,
			);
			assert.ok(restored !== undefined);
		});
		assert.deepEqual(page.errors, []);
	});

	it("shows a session's pull requests with their state and asks the server to refresh those due", async () => {
		await page.screen.findByText("Fix the header");
		await waitFor(() => {
			const link = document.querySelector<HTMLAnchorElement>("[data-threads-pulls] a");
			assert.ok(link !== null);
			assert.equal(link.getAttribute("href"), PULL_URL);
			assert.equal(link.dataset.pullState, "open");
			assert.ok(link.textContent?.includes("#42"));
			assert.ok(link.textContent?.includes("Open"));
		});
		await waitFor(() => {
			assert.ok(page.log.calls.some((call) => call.contract === SessionPulls.name && call.method === "refresh"));
		});
		assert.deepEqual(page.errors, []);
	});
});
