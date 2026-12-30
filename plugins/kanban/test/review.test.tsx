// The form of a review, in a page of a real browser on a real Pi: a person chooses how the card lands, a pull request too,
// and a card that went back to work asks nothing any more.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import threadsWeb from "../../threads/web.tsx";
import { type BoardId, BoardKind } from "../contract.ts";
import { card } from "./card.ts";
import { answerOf, changeTo, offered, putCards } from "./cards.node.ts";

/** The ask as the Inbox opens it. */
function Ask({ request }: { readonly request: RequestId }) {
	return <RequestSheet state={useRequest(request)} />;
}

const landing = () => document.querySelector<HTMLSelectElement>("[data-kanban-land-how]");
const land = () => document.querySelector<HTMLButtonElement>("[data-kanban-review-land]");

/** The review of a card in Review, drawn for the owner. */
async function review() {
	const page = await componentPage({ as: "owner", facets: [{ name: "threads", facet: threadsWeb }] });
	const board = (await page.make(BoardKind, { name: "Sprint" })) as BoardId;
	const work = card({ id: "c1", title: "Fix login", status: "review" });
	await putCards(board, [work]);
	const request = await offered(page.team, page.person, board, work);
	page.render(<Ask request={request} />);
	await waitFor(() => assert.equal(land()?.disabled, false));
	return { page, board, work, request };
}

it("starts at the board's way of landing, and lands as a pull request when that is picked", async () => {
	const { page, request } = await review();
	await waitFor(() => assert.equal(landing()?.value, "local", "the board's own setting"));
	assert.equal(land()!.textContent, "Land it");
	fireEvent.change(landing()!, { target: { value: "pr" } });
	assert.notEqual(land()!.textContent, "Land it", "the button says what it does");
	await page.user.click(land()!);
	await waitFor(async () => assert.deepEqual(await answerOf(request), { land: true, publish: "pr" }));
});

it("asks nothing once its card is back in work", async () => {
	const { board, work } = await review();
	await changeTo(board, { ...work, status: "working" });
	await waitFor(() => assert.ok(document.querySelector("[data-kanban-review-over]") !== null));
	assert.equal(land(), null);
});
