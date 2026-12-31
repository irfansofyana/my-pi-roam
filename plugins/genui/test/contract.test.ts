// What a form and a chart may be, what a form takes for an answer, and a chart's numbers.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Chart, checkAnswer, checkChart, checkForm, type FormSpec, withRecommended } from "../contract.ts";
import { cut, numberText, ticksOf, withUnit } from "../scale.ts";

const FORM: FormSpec = {
	title: "T",
	fields: [
		{ id: "a", label: "A", kind: "choice", options: [{ label: "x" }, { label: "y" }] },
		{ id: "b", label: "B", kind: "number", optional: true },
	],
};
const LINE: Chart = { type: "line", title: "T", labels: ["1", "2"], series: [{ name: "s", values: [1, null] }] };

describe("a form", () => {
	it("needs its own ids, and options exactly where they are picked from", () => {
		checkForm(FORM);
		const [a, b] = FORM.fields;
		assert.throws(() => checkForm({ ...FORM, fields: [a!, { ...b!, id: "a" }] }), /id of its own/);
		assert.throws(() => checkForm({ ...FORM, fields: [{ ...a!, options: [{ label: "x" }] }] }), /two options/);
		assert.throws(
			() => checkForm({ ...FORM, fields: [{ ...a!, options: [{ label: "x" }, { label: "x" }] }] }),
			/twice/,
		);
		assert.throws(() => checkForm({ ...FORM, fields: [{ ...b!, options: [{ label: "x" }] }] }), /takes no options/);
	});

	it("suggests what the agent recommends for choices still open only", () => {
		const options = [{ label: "x", recommended: true }, { label: "y" }, { label: "z", recommended: true }];
		const form: FormSpec = {
			title: "T",
			fields: [
				{ id: "one", label: "One", kind: "choice", options },
				{ id: "many", label: "Many", kind: "choices", options },
			],
		};
		const all = withRecommended(form, { values: [] })!;
		assert.deepEqual(all, [
			{ id: "one", value: "x" },
			{ id: "many", value: ["x", "z"] },
		]);
		checkAnswer(form, { values: all });
		const picked = { id: "one", value: "y" };
		assert.deepEqual(withRecommended(form, { values: [picked] }), [picked, { id: "many", value: ["x", "z"] }]);
		assert.equal(withRecommended(form, { values: all }), undefined);
		assert.equal(withRecommended(FORM, { values: [] }), undefined);
	});

	it("takes answers of its fields' kinds only, each once, the needed ones all there", () => {
		checkAnswer(FORM, { values: [{ id: "a", value: "x" }] });
		assert.throws(() => checkAnswer(FORM, { values: [] }), /"A" needs an answer/);
		assert.throws(() => checkAnswer(FORM, { values: [{ id: "a", value: "z" }] }), /doesn't take/);
		assert.throws(() => checkAnswer(FORM, { values: [{ id: "c", value: "x" }] }), /takes no answer for c/);
		const x = { id: "a", value: "x" };
		assert.throws(() => checkAnswer(FORM, { values: [x, x] }), /takes no answer for a/);
	});
});

describe("a chart", () => {
	it("has one value per label, a value at all, and few enough bars", () => {
		checkChart(LINE);
		assert.throws(() => checkChart({ ...LINE, labels: ["1"] }), /2 values for 1 labels/);
		assert.throws(() => checkChart({ ...LINE, series: [{ name: "s", values: [null, null] }] }), /no values/);
		const labels = Array.from({ length: 25 }, (_, at) => `${at}`);
		assert.throws(
			() => checkChart({ ...LINE, type: "bar", labels, series: [{ name: "s", values: labels.map(Number) }] }),
			/at most 24/,
		);
	});

	it("steps its axis evenly through zero", () => {
		assert.deepEqual(ticksOf(3, 42, 4), [0, 20, 40, 60]);
		assert.deepEqual(ticksOf(-5, 10, 3), [-5, 0, 5, 10]);
		assert.deepEqual(ticksOf(0.1, 0.3, 3), [0, 0.1, 0.2, 0.3]);
		assert.ok(ticksOf(0, 0, 4).length >= 2, "all zero still has an axis");
	});

	it("writes values short on the axis, whole beside a mark, and cuts long names", () => {
		assert.equal(numberText(1_234_567, true), "1.2M");
		assert.equal(withUnit(1_234.5, "ms"), "1,234.5 ms");
		assert.equal(withUnit(12, "%"), "12%");
		assert.equal(cut("abcdefghij", 34), "abcd…");
	});
});
