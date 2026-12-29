// Makes `turn.png`: the light that turns through the six dots of a working session. After an edit:
//
//   node look/icons/turn.ts
//
// It is an image that moves (APNG), and `look.css` uses only its transparency, as a mask. So it has no color.

import { writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

const SIZE = 24;
const FRAMES = 12;
/** One turn, in milliseconds. */
const TURN = 1200;
/** How much of a dot still shows when the light is away. */
const REST = 0.22;
/** The part of a turn in which a dot gets brighter. In the rest it gets dark again. */
const RISE = 0.8;

/** How bright the light is at `turn` (0 to 1) of the circle, clockwise from its start. */
const light = (turn: number) => REST + (1 - REST) * (turn < RISE ? turn / RISE : (1 - turn) / (1 - RISE));

/** The pixels of one frame: gray and transparency, with a byte before each row that says "no filter". */
function pixels(frame: number): Buffer {
	const rows = Buffer.alloc(SIZE * (1 + 2 * SIZE));
	for (let y = 0; y < SIZE; y += 1)
		for (let x = 0; x < SIZE; x += 1) {
			const clockwise = Math.atan2(x + 0.5 - SIZE / 2, SIZE / 2 - y - 0.5) / (2 * Math.PI);
			rows[y * (1 + 2 * SIZE) + 2 + 2 * x] = Math.round(255 * light((clockwise - frame / FRAMES + 2) % 1));
		}
	return deflateSync(rows, { level: 9 });
}

const u32 = (...values: number[]) => Buffer.concat(values.map((it) => Buffer.from(Uint32Array.of(it).buffer).swap32()));
const u16 = (...values: number[]) => Buffer.concat(values.map((it) => Buffer.from(Uint16Array.of(it).buffer).swap16()));
const chunk = (name: string, ...data: Uint8Array[]) => {
	const body = Buffer.concat([Buffer.from(name), ...data]);
	return Buffer.concat([u32(body.length - 4), body, u32(crc32(body))]);
};

let order = 0;
const frames = Array.from({ length: FRAMES }, (_, frame) => [
	// The size and the place of the frame, how long it shows, and that it replaces the one before.
	chunk("fcTL", u32(order++, SIZE, SIZE, 0, 0), u16(TURN / FRAMES, 1000), Buffer.from([1, 0])),
	frame === 0 ? chunk("IDAT", pixels(frame)) : chunk("fdAT", u32(order++), pixels(frame)),
]).flat();
writeFileSync(
	new URL("turn.png", import.meta.url),
	Buffer.concat([
		Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
		// 8 bits, gray with transparency.
		chunk("IHDR", u32(SIZE, SIZE), Buffer.from([8, 4, 0, 0, 0])),
		// The number of frames, and that they never end.
		chunk("acTL", u32(FRAMES, 0)),
		...frames,
		chunk("IEND"),
	]),
);
