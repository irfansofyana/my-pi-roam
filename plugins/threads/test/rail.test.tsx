// The Threads rail in a page of a real browser on a real Pi: the tab with the coding app's page around it, a session's
// two-line row, quick Snooze opening the sheet, Settle writing the person's filed marks, the Archived group, and pull
// request links.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type EpochMs, MyMarks, type SessionId, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { targetPath } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor, within } from "@testing-library/dom";
import { Filed, SessionPulls, SnoozedUntil } from "../contract.ts";
import { foundPull } from "./pulls.node.ts";

const PULL_URL = "https://github.com/acme/shop/pull/42";

function Page() {
	return <PageView current page={usePageView()} />;
}

type World = {
	readonly page: ComponentPage;
	readonly project: WorkspaceId;
	/** Fix the header, idle; Ship the footer, at work; Break the build, failed; Old task, archived: all in Shop. */
	readonly session: WorkspaceId;
	readonly workingSession: WorkspaceId;
	readonly failedSession: WorkspaceId;
	readonly archivedSession: WorkspaceId;
	/** Six chats in no project, the newest first. */
	readonly chats: readonly WorkspaceId[];
};

/** The owner's coding app over the project Shop and six chats; `pull`: the idle session has a pull request. */
async function rail({ pull = false } = {}): Promise<World> {
	let world: Omit<World, "page"> | undefined;
	const page = await componentPage({
		as: "owner",
		address: async ({ pi, person }, things) => {
			const by = { kind: "person", person } as const;
			const now = Date.now();
			const place = { kind: Project.name, name: "Shop", workspace: pi, input: { folder: "/tmp" }, by };
			const project = await things.makeWorkspace(place);
			const session = async (
				name: string,
				workspace: WorkspaceId,
				attention: "none" | "working" | "failed" = "none",
				age = 0,
			) => {
				const row = await things.makeWorkspace({ kind: SessionWorkspace.name, name, workspace, input: {}, by });
				const touchedAt = (now - age) as EpochMs;
				await things.setFacts({ row, kind: SessionWorkspace.name, touchedAt, attention });
				return row;
			};
			const chats: WorkspaceId[] = [];
			for (let n = 1; n <= 6; n++) chats.push(await session(`Chat ${n}`, pi, "none", n * 60_000));
			const archivedSession = await session("Old task", project);
			await things.setArchived({ workspace: archivedSession, parent: project, archived: true });
			world = {
				project,
				session: await session("Fix the header", project),
				workingSession: await session("Ship the footer", project, "working"),
				failedSession: await session("Break the build", project, "failed"),
				archivedSession,
				chats,
			};
			if (pull) await foundPull(world.session as string as SessionId, PULL_URL);
			return targetPath([pi], { kind: "workspace", workspace: pi }, { kind: "app", app: CodingApp });
		},
	});
	page.render(<Page />);
	await page.loaded();
	return { page, ...world! };
}

/** The marks the page set on a session, by mark name. */
function marksSet(page: ComponentPage): readonly { readonly mark: string; readonly value: unknown }[] {
	return page.calls.log
		.filter((call) => call.contract === MyMarks.name && call.method === "set")
		.map((call) => call.args[0] as { readonly mark: string; readonly value: unknown });
}

describe("the Threads rail", () => {
	it("shows the session under Open with its second line, and Projects has the project tree", async () => {
		const { page, project, session, workingSession, failedSession } = await rail();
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
		const projectFold = await waitFor(() => {
			const found = document.querySelector<HTMLButtonElement>(`[data-coding-fold="${project}"]`);
			assert.ok(found !== null);
			return found;
		});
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
	});

	it("has one search above the tabs, whichever shows", async () => {
		const { page } = await rail();
		const searches = () => document.querySelectorAll("[data-threads-search-field]");
		const projects = await page.screen.findByRole("tab", { name: "Projects" });
		assert.equal(searches().length, 1);
		assert.ok(searches()[0]!.compareDocumentPosition(projects) & Node.DOCUMENT_POSITION_FOLLOWING);
		await page.user.click(projects);
		assert.equal(searches().length, 1);
	});

	it("groups the chats in no project under Recents, once each, and leaves the projects in the tree", async () => {
		const { page, project, chats } = await rail();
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
	});

	it("Snooze opens the sheet and a chosen time files the session as snoozed", async () => {
		const { page, session } = await rail();
		await page.screen.findByText("Fix the header");
		const row = document.querySelector(`[data-threads-row="${session}"]`)!;
		await page.user.hover(row);
		await page.user.click(await within(row as HTMLElement).findByRole("button", { name: "Snooze" }));
		await page.screen.findByText("Snooze Fix the header");
		await page.user.click(await page.screen.findByRole("button", { name: "1 hour" }));
		await waitFor(() => {
			const filed = marksSet(page).find((call) => call.mark === Filed.name);
			assert.equal(filed?.value, "snoozed");
		});
		await waitFor(() => {
			assert.equal(document.querySelector('[data-threads-group="snoozed"] [data-threads-count]')?.textContent, "1");
			assert.equal(document.querySelector(`[data-threads-group="open"] [data-threads-row="${session}"]`), null);
		});
		await waitFor(() => {
			const until = marksSet(page).find((call) => call.mark === SnoozedUntil.name);
			assert.equal(typeof until?.value, "number");
		});
	});

	it("Settle files the session as settled and takes it out of Open", async () => {
		const { page, session } = await rail();
		await page.screen.findByText("Fix the header");
		const row = document.querySelector(`[data-threads-row="${session}"]`)!;
		await page.user.hover(row);
		await page.user.click(await within(row as HTMLElement).findByRole("button", { name: "Settle" }));
		await waitFor(() => {
			const filed = marksSet(page).find((call) => call.mark === Filed.name);
			assert.equal(filed?.value, "settled");
		});
		await waitFor(() => {
			assert.equal(document.querySelector('[data-threads-group="settled"] [data-threads-count]')?.textContent, "1");
			assert.equal(document.querySelector(`[data-threads-group="open"] [data-threads-row="${session}"]`), null);
		});
	});

	it("pins and unpins a session from its row's menu on the Threads tab", async () => {
		const { page, session } = await rail();
		const inGroup = (group: string) =>
			document.querySelector<HTMLElement>(`[data-threads-group="${group}"] [data-threads-row="${session}"]`);
		const choose = async (group: string, item: string) => {
			const row = await waitFor(() => {
				const found = inGroup(group)?.querySelector<HTMLElement>("[data-coding-row]");
				assert.ok(found);
				return found;
			});
			await page.user.click(row, "right");
			// Read whole: the menu says it is loading until it has what its items need.
			const offered = () => page.screen.queryAllByRole("menuitem").map((found) => found.textContent);
			await waitFor(() => assert.ok(offered().includes(item), `the menu offers ${offered().join(", ")}`));
			await page.user.click(page.screen.getByRole("menuitem", { name: item }));
		};
		await page.screen.findByText("Fix the header");
		await page.loaded();
		await choose("open", "Pin");
		await waitFor(() => assert.ok(inGroup("pinned") !== null && inGroup("open") === null));
		// The coding app's own Pinned section is there for its menus only: the session shows once.
		assert.equal(page.screen.getAllByRole("link", { name: /Fix the header/ }).length, 1);
		await choose("pinned", "Unpin");
		await waitFor(() => assert.ok(inGroup("open") !== null && inGroup("pinned") === null));
	});

	it("folds Archived open and a press restores and opens its session", async () => {
		const { page, archivedSession } = await rail();
		await page.screen.findByText("Fix the header");
		await page.user.click(document.querySelector('[data-threads-group="archived"] button')!);
		await page.screen.findByText("Old task");
		await page.user.click(await page.screen.findByRole("button", { name: /Old task/ }));
		await waitFor(() => {
			const restored = page.calls.log.find(
				(call) =>
					call.contract === Workspace.name &&
					call.method === "archiveWorkspace" &&
					(call.args[0] as { workspace?: unknown }).workspace === archivedSession &&
					(call.args[0] as { archived?: unknown }).archived === false,
			);
			assert.ok(restored !== undefined);
		});
	});

	it("shows a session's pull requests with their state and asks the server to refresh those due", async () => {
		const { page } = await rail({ pull: true });
		await page.screen.findByText("Fix the header");
		await waitFor(() => {
			const link = document.querySelector<HTMLAnchorElement>("[data-threads-pulls] a");
			assert.ok(link !== null);
			assert.equal(link.getAttribute("href"), PULL_URL);
			assert.equal(link.dataset.pullState, "open");
			assert.ok(link.textContent?.includes("#42"));
			assert.ok(link.textContent?.includes("Open"));
		});
		// The machine it was found on is none of this server's, so nothing asks GitHub.
		await waitFor(() =>
			assert.ok(page.calls.log.some((call) => call.contract === SessionPulls.name && call.method === "refresh")),
		);
	});
});
