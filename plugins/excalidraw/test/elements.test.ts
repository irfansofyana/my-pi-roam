// What is read of elements without Excalidraw, the hosted server's answers, and the unfinished call's elements.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { elementsIn, framed, listed, placed, startsFrom } from "../elements.ts";
import { answerIn, hosts } from "../hosted.ts";

describe("elements", () => {
	it("takes only an array of objects", () => {
		assert.deepEqual(elementsIn('[{"type":"rectangle"}]'), [{ type: "rectangle" }]);
		for (const text of ["", "{}", "null", "[1]", "[null]", '[{"type":']) assert.equal(elementsIn(text), undefined);
	});

	it("puts a 4:3 camera over a drawing that has none, and leaves one that has", () => {
		const drawing = [
			{ type: "rectangle", id: "a", x: 1000, y: 2000, width: 200, height: 100 },
			{
				type: "arrow",
				id: "b",
				x: 1200,
				y: 2050,
				width: 0,
				height: 0,
				points: [
					[0, 0],
					[300, -400],
				],
			},
		];
		const [camera, ...rest] = framed(drawing) as Record<string, number>[];
		assert.deepEqual(rest, drawing);
		assert.equal(camera!.width! / camera!.height!, 4 / 3);
		assert.ok(camera!.x! <= 1000 && camera!.x! + camera!.width! >= 1500, "from the box to the arrow's end");
		assert.ok(camera!.y! <= 1650 && camera!.y! + camera!.height! >= 2100, "from the arrow's end to the box's foot");
		const own = [{ type: "cameraUpdate", x: 0, y: 0, width: 400, height: 300 }, ...drawing];
		assert.equal(framed(own), own);
		assert.deepEqual(framed([]), []);
	});

	it("gives the app the editor's texts by the point they are aligned to, and a model's as they are", () => {
		const label = { type: "text", id: "t", x: 100, y: 50, width: 80, height: 20, textAlign: "center" };
		const kept = { ...label, verticalAlign: "middle", versionNonce: 7 };
		const [moved, corner, raw] = placed([kept, { ...kept, textAlign: "left", verticalAlign: "top" }, label]);
		assert.deepEqual([moved?.x, moved?.y], [140, 60]);
		assert.deepEqual([corner?.x, corner?.y], [100, 50]);
		assert.equal(raw, label);
	});

	it("lists a drawing a line each, without its camera and what was deleted", () => {
		const text = listed([
			{ type: "cameraUpdate", x: 0, y: 0 },
			{ type: "rectangle", id: "a", x: 1.4, y: 2, width: 30, height: 40, label: { text: "Pay\nnow" } },
			{ type: "text", id: "b", x: 0, y: 0, text: "Hi" },
			{ type: "ellipse", id: "c", isDeleted: true },
		]);
		assert.equal(text, 'rectangle a at (1,2) 30x40 "Pay\\nnow"\ntext b at (0,0) 0x0 "Hi"');
		const many = listed(Array.from({ length: 5_000 }, (_, at) => ({ type: "line", id: `line-${at}` })));
		assert.ok(many.length < 21_000);
		assert.match(many, /… and \d+ more$/);
	});

	it("finds the drawing another starts from", () => {
		assert.equal(startsFrom([{ type: "restoreCheckpoint", id: "abc" }]), "abc");
		assert.equal(startsFrom([{ type: "rectangle", id: "abc" }]), undefined);
	});
});

describe("the hosted server's answers", () => {
	it("reads JSON and server-sent events, past other messages", () => {
		assert.deepEqual(answerIn('{"jsonrpc":"2.0","id":1,"result":{"a":1}}')?.result, { a: 1 });
		const events =
			'event: message\r\ndata: {"method":"ping"}\r\n\r\nevent: message\r\ndata: {"id":1,"result":{}}\r\n\r\n';
		assert.deepEqual(answerIn(events)?.result, {});
		assert.equal(answerIn("<html>Bad gateway</html>"), undefined);
	});

	it("lets only plain https origins into the frame's policy", () => {
		const said = [
			"https://esm.sh",
			"http://esm.sh",
			"*",
			"https://*.esm.sh",
			"https://a.b; script-src *",
			"data:",
			4,
		];
		assert.deepEqual(hosts(said), ["https://esm.sh"]);
		assert.deepEqual(hosts(undefined), []);
	});
});
