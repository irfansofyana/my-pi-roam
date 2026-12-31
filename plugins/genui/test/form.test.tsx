// The form of an agent's ask, in a page of a real browser on a real Pi: Send waits for every needed answer, what was
// sent shows afterwards, and Skip answers nothing.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { FormSpec } from "../contract.ts";
import { askedWith } from "./form.node.ts";

const FORM: FormSpec = {
	title: "Deploy setup",
	fields: [
		{
			id: "where",
			label: "Where to?",
			kind: "choice",
			options: [{ label: "Staging", recommended: true }, { label: "Live" }],
		},
		{
			id: "parts",
			label: "Which parts?",
			kind: "choices",
			options: [{ label: "API" }, { label: "Web" }, { label: "Jobs" }],
		},
		{ id: "count", label: "How many?", kind: "number" },
		{ id: "backup", label: "Back up first?", kind: "yes_no" },
		{ id: "why", label: "Reason", kind: "text", optional: true },
	],
};

/** The ask as the Inbox opens it: a chat's card draws the same form, but only at a real entry of a transcript. */
function Ask({ request }: { readonly request: RequestId }) {
	return <RequestSheet state={useRequest(request)} />;
}

const one = (name: string) => document.querySelector<HTMLElement>(`[data-genui-${name}]`);

/** The form asked in Team, drawn for the owner. */
async function asked() {
	const page = await componentPage({ as: "owner" });
	page.render(<Ask request={await askedWith(page.team, page.person, FORM)} />);
	await waitFor(() => assert.ok(one("form")));
	return page;
}

it("sends once every needed field is filled, and shows what was sent", async () => {
	const page = await asked();
	const { screen, user } = page;
	const disabled = () => one("send")!.hasAttribute("disabled");
	assert.equal(disabled(), true);
	await user.click(screen.getByRole("radio", { name: /Staging/ }));
	await user.click(screen.getByRole("checkbox", { name: "Web" }));
	await user.click(screen.getByRole("checkbox", { name: "API" }));
	await user.type(screen.getByRole("spinbutton"), "1.5");
	assert.equal(disabled(), true, "yes or no is still open");
	await user.click(screen.getByRole("radio", { name: "No" }));
	await waitFor(() => assert.equal(disabled(), false));
	await user.type(one("note")!, "After lunch");
	await user.click(one("send")!);
	await waitFor(() => assert.ok(one("sent")));
	const said = [...document.querySelectorAll("[data-genui-sent] dd")].map((each) => each.textContent);
	assert.deepEqual(said, ["Staging", "API, Web", "1.5", "No", "After lunch"]);
});

it("keeps what was filled in while the form is off the screen", async () => {
	const page = await componentPage({ as: "owner" });
	const request = await askedWith(page.team, page.person, FORM);
	page.render(<Ask request={request} />);
	await waitFor(() => assert.ok(one("form")));
	await page.user.click(page.screen.getByRole("checkbox", { name: "Jobs" }));
	await page.user.type(one("note")!, "Later");
	page.render(<p>Another session</p>);
	await waitFor(() => assert.equal(one("form"), null));
	page.render(<Ask request={request} />);
	await waitFor(() => assert.ok(one("form")));
	assert.equal(page.screen.getByRole<HTMLInputElement>("checkbox", { name: "Jobs" }).checked, true);
	assert.equal((one("note") as HTMLTextAreaElement).value, "Later");
});

it("skips without an answer", async () => {
	const page = await asked();
	await page.user.click(one("skip")!);
	await waitFor(() => assert.equal(one("form"), null));
	assert.equal(one("sent"), null);
	await page.screen.findByText("Skipped.");
});

it("fills in by keyboard, and takes the agent's suggestions where nothing is picked yet", async () => {
	const { screen, user } = await asked();
	const radio = (name: RegExp) => screen.getByRole<HTMLInputElement>("radio", { name });
	const box = (name: string) => screen.getByRole<HTMLInputElement>("checkbox", { name });
	await user.click(radio(/Live/));
	assert.equal(one("recommended"), null, "what the person picked stays");
	await user.keyboard("1");
	await waitFor(() => assert.equal(radio(/Staging/).checked, true));
	await user.click(box("API"));
	await user.keyboard("3");
	await waitFor(() => assert.equal(box("Jobs").checked, true));
	await user.keyboard("1");
	await waitFor(() => assert.equal(box("API").checked, false));

	// Not all answered: it goes to what is missing instead of sending.
	await user.keyboard("{Control>}{Enter}{/Control}");
	await waitFor(() => assert.ok(document.activeElement === screen.getByRole("spinbutton")));
	await user.keyboard("2");
	await user.click(radio(/Yes/));
	await waitFor(() => assert.equal(one("send")!.hasAttribute("disabled"), false));
	await user.keyboard("{Control>}{Enter}{/Control}");
	await waitFor(() => assert.ok(one("sent")));
	const said = [...document.querySelectorAll("[data-genui-sent] dd")].map((each) => each.textContent);
	assert.deepEqual(said, ["Staging", "Jobs", "2", "Yes"]);
});

it("picks what the agent recommends on one press", async () => {
	const { screen, user } = await asked();
	await user.click(one("recommended")!);
	await waitFor(() => assert.equal(screen.getByRole<HTMLInputElement>("radio", { name: /Staging/ }).checked, true));
	assert.equal(one("recommended"), null);
});
