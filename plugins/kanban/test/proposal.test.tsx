// The form of an agent's proposed cards, in a page of a real browser on a real Pi: the ticked ones are made on the board
// by the person, and none are when they want none.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import threadsWeb from "../../threads/web.tsx";
import { type BoardId, BoardKind } from "../contract.ts";
import { cardsOf, proposed } from "./cards.node.ts";

/** The ask as the Inbox opens it: a chat's card draws the same form, but only at a real entry of a transcript. */
function Ask({ request }: { readonly request: RequestId }) {
	return <RequestSheet state={useRequest(request)} />;
}

const one = (name: string) => document.querySelector<HTMLElement>(`[data-kanban-proposal${name}]`);

/** The proposal of three cards for a new board, drawn for the owner. */
async function proposal() {
	const page = await componentPage({ as: "owner", facets: [{ name: "threads", facet: threadsWeb }] });
	const board = (await page.make(BoardKind, { name: "Sprint" })) as BoardId;
	const cards = [{ title: "Fix login", labels: ["bug"] }, { title: "Write docs" }, { title: "Ship it" }];
	page.render(<Ask request={await proposed(page.team, page.person, board, cards)} />);
	await waitFor(() => assert.equal(one("-create")?.hasAttribute("disabled"), false));
	return { page, board };
}

it("makes the ticked cards as the person, and says how many", async () => {
	const { page, board } = await proposal();
	assert.equal(one("-create")!.textContent, "Create 3 cards");
	await page.user.click(page.screen.getByRole("checkbox", { name: /Write docs/ }));
	assert.equal(one("-create")!.textContent, "Create 2 cards");
	await page.user.click(one("-create")!);
	await waitFor(() => assert.match(one("-outcome")?.textContent ?? "", /2 cards created\./));
	const made = [...(await cardsOf(board))].sort((a, b) => a.number - b.number);
	assert.deepEqual(
		made.map((card) => [card.title, card.author.id]),
		[
			["Fix login", page.person],
			["Ship it", page.person],
		],
	);
});

it("makes nothing when the person wants none of them", async () => {
	const { page, board } = await proposal();
	await page.user.click(one("-none")!);
	await waitFor(() => assert.match(one("-outcome")?.textContent ?? "", /No cards created\./));
	assert.equal((await cardsOf(board)).length, 0);
});
