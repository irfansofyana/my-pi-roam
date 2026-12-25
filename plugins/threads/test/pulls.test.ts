// The pull request rules: which addresses a message or a shell command names, when a session's shell work may have
// changed a pull request's state, when one is due to be read again, and how `gh pr view`'s answer is read.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dueAt, pullsNamed, pullsRun, readOf, urlOf } from "../pulls.ts";

const URL = "https://github.com/acme/shop/pull/12";
const MINUTE = 60_000;

describe("pullsNamed", () => {
	it("finds whole GitHub pull request links, each once", () => {
		const text = `Look at ${URL} and also ${URL}.`;
		assert.deepEqual(pullsNamed(text), [URL]);
		assert.equal(urlOf("acme/shop", 12), URL);
		assert.deepEqual(pullsNamed("no links here"), []);
	});
});

describe("pullsRun", () => {
	it("reads the pull request a gh pr create printed on a line of its own", () => {
		const out = `Creating pull request for feature in acme/shop\n\n${URL}\n`;
		assert.deepEqual(pullsRun('gh pr create --title "Add a thing"', out), { urls: [URL], changed: false });
	});

	it("reads a gh pr action that names a pull request by its address, and notices state changes", () => {
		const merge = pullsRun(`gh pr merge ${URL} --squash`, "");
		assert.deepEqual(merge, { urls: [URL], changed: true });
		const ready = pullsRun(`gh pr ready ${URL}`, "");
		assert.deepEqual(ready, { urls: [URL], changed: true });
		const checkout = pullsRun(`env GH_TOKEN=x gh pr checkout ${URL}`, "");
		assert.deepEqual(checkout, { urls: [URL], changed: false });
	});

	it("ignores a create's output beside a listing command", () => {
		const out = `${URL}\n`;
		assert.deepEqual(pullsRun("gh pr list && gh pr create --title x", out), { urls: [], changed: false });
	});

	it("reads a script through wrappers and after command separators", () => {
		const script = `cd repo && GH_TOKEN=x gh pr merge ${URL}; true`;
		assert.deepEqual(pullsRun(script, ""), { urls: [URL], changed: true });
	});
});

describe("dueAt", () => {
	const syncedAt = 1_000 * MINUTE;
	it("asks again every 5 minutes while open or draft, hourly when closed, and never once merged (besides never synced)", () => {
		assert.equal(dueAt({ state: "open", syncedAt }), syncedAt + 5 * MINUTE);
		assert.equal(dueAt({ state: "draft", syncedAt }), syncedAt + 5 * MINUTE);
		assert.equal(dueAt({ state: "closed", syncedAt }), syncedAt + 60 * MINUTE);
		assert.equal(dueAt({ state: "merged", syncedAt }), Number.POSITIVE_INFINITY);
		assert.equal(dueAt({ state: "open", syncedAt: 0 }), 5 * MINUTE);
	});
});

describe("readOf", () => {
	it("reads gh pr view's title, state and draft flag", () => {
		assert.deepEqual(readOf('{"title":"Add a thing","state":"OPEN","isDraft":false}'), {
			title: "Add a thing",
			state: "open",
		});
		assert.deepEqual(readOf('{"title":"WIP","state":"OPEN","isDraft":true}'), {
			title: "WIP",
			state: "draft",
		});
		assert.deepEqual(readOf('{"title":"Merged","state":"MERGED","isDraft":false}'), {
			title: "Merged",
			state: "merged",
		});
		assert.deepEqual(readOf('{"title":"Closed","state":"CLOSED","isDraft":false}'), {
			title: "Closed",
			state: "closed",
		});
	});

	it("rejects an answer that is not one", () => {
		assert.equal(readOf("not json"), undefined);
		assert.equal(readOf('{"title":"x","state":"WEIRD","isDraft":false}'), undefined);
		assert.equal(readOf('{"title":2,"state":"OPEN","isDraft":false}'), undefined);
		assert.equal(readOf("null"), undefined);
	});
});
