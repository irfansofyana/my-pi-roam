// The page tools' cards: a call's opened step names the page it made or changed as it is called now, and opens it beside
// the chat.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { type CardCall, SessionSideProvider } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import type { ComponentType } from "react";
import { PageKind } from "../contract.ts";
import { PagePane } from "../contract.web.ts";
import { MAKE_CARD, WRITE_CARD } from "../tool-cards.tsx";
import artifactsWeb from "../web.tsx";

const pi = ids.workspace("pi");
const page = ids.thing("p1", PageKind);
const call = {
	name: "artifacts__page__edit",
	args: { kind: "cut", text: '{"page":"p' },
	status: "done",
	session: pi as unknown as CardCall["session"],
	subject: { page, name: "Week" },
} as CardCall;

let standIns: PageStandIns;
beforeEach(async () => {
	standIns = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: page, kind: PageKind.name, name: "Week two", ticks: ["read"] }],
			},
			builtIns: ["things", "coding", "transcript", "preferences"],
			facets: [{ name: "artifacts", facet: artifactsWeb }],
			address: `/w/${pi}`,
		},
		context,
	);
});
afterEach(() => standIns.close(context));

it("names a made page in its line", () => {
	assert.equal(MAKE_CARD.describe!(call).object, "Week");
	assert.equal(MAKE_CARD.describe!({ ...call, subject: null }).object, undefined);
});

it("shows the page by its name now, and opens it beside the chat", async () => {
	const opened: unknown[][] = [];
	const side = { area: "a", open: (...asked: unknown[]) => void opened.push(asked) };
	const Detail = WRITE_CARD.callDetail as ComponentType<{ call: CardCall }>;
	standIns.render(
		<SessionSideProvider value={side}>
			<Detail call={call} />
		</SessionSideProvider>,
	);
	await waitFor(() => assert.match(document.body.textContent ?? "", /Week two/));
	await standIns.user.click(document.querySelector("[data-artifacts-card] button")!);
	assert.deepEqual(opened, [[PagePane, page]]);
});
