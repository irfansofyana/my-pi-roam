// The page tools' cards: a call's opened step names the page it made or changed as it is called now, and opens it beside
// the chat.

import assert from "node:assert/strict";
import { it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { type CardCall, SessionSideProvider } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import type { ComponentType } from "react";
import { type PageId, PageKind } from "../contract.ts";
import { PagePane } from "../contract.web.ts";
import { MAKE_CARD, WRITE_CARD } from "../tool-cards.tsx";

/** A call that changed `page`, which was called Week then. */
const callOn = (page: PageId, session: string) =>
	({
		name: "artifacts__page__edit",
		args: { kind: "cut", text: '{"page":"p' },
		status: "done",
		session: session as CardCall["session"],
		subject: { page, name: "Week" },
	}) as CardCall;

it("names a made page in its line", () => {
	const call = callOn(ids.thing("p1", PageKind), "s1");
	assert.equal(MAKE_CARD.describe!(call).object, "Week");
	assert.equal(MAKE_CARD.describe!({ ...call, subject: null }).object, undefined);
});

it("shows the page by its name now, and opens it beside the chat", async () => {
	const page = await componentPage();
	const made = await page.make(PageKind, { name: "Week two", input: { source: "# Week" } });
	const opened: unknown[][] = [];
	const side = { area: "a", open: (...asked: unknown[]) => void opened.push(asked) };
	const Detail = WRITE_CARD.callDetail as ComponentType<{ call: CardCall }>;
	page.render(
		<SessionSideProvider value={side}>
			<Detail call={callOn(made, page.team)} />
		</SessionSideProvider>,
	);
	await waitFor(() => assert.match(document.body.textContent ?? "", /Week two/));
	await page.user.click(document.querySelector("[data-artifacts-card] button")!);
	assert.deepEqual(opened, [[PagePane, made]]);
});
