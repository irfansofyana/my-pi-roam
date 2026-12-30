// What a drawing's elements say, read without Excalidraw: whether a text is an array of them, the camera that shows all
// of them, and a short list for the agent. Elements come from a model, a person or the hosted server: each field is
// checked as it is read.

/** One element, its fields unchecked. */
export type Element = Readonly<Record<string, unknown>>;

/** The elements in JSON text `text`; `undefined` when it is no array of objects. */
export function elementsIn(text: string): readonly Element[] | undefined {
	try {
		const value: unknown = JSON.parse(text);
		if (!Array.isArray(value)) return undefined;
		return value.every((one) => typeof one === "object" && one !== null && !Array.isArray(one)) ? value : undefined;
	} catch {
		return undefined;
	}
}

const number = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** The id of the drawing `elements` start from; none for a new one. */
export function startsFrom(elements: readonly Element[]): string | undefined {
	const id = elements.find((one) => one.type === "restoreCheckpoint")?.id;
	return typeof id === "string" ? id : undefined;
}

/** The free room around a whole drawing. */
const ROOM = 40;

/**
 * `elements` with a camera over all of them. The editor's elements have none, and the app then looks at a fixed area,
 * which a drawing made elsewhere may be outside of.
 */
export function framed(elements: readonly Element[]): readonly Element[] {
	if (elements.length === 0 || elements.some((one) => one.type === "cameraUpdate")) return elements;
	let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
	for (const one of elements) {
		const points = Array.isArray(one.points) ? one.points.filter(Array.isArray) : [];
		const corners =
			points.length > 0
				? points
				: [
						[0, 0],
						[one.width, one.height],
					];
		for (const [x, y] of corners) {
			left = Math.min(left, number(one.x) + number(x));
			right = Math.max(right, number(one.x) + number(x));
			top = Math.min(top, number(one.y) + number(y));
			bottom = Math.max(bottom, number(one.y) + number(y));
		}
	}
	// 4:3, as the app shows it: the shorter side grows, the drawing in the middle.
	const width = Math.ceil(Math.max(right - left + 2 * ROOM, ((bottom - top + 2 * ROOM) * 4) / 3) / 4) * 4;
	const height = (width * 3) / 4;
	const camera = {
		type: "cameraUpdate",
		x: Math.round((left + right - width) / 2),
		y: Math.round((top + bottom - height) / 2),
		width,
		height,
	};
	return [camera, ...elements];
}

/** How much of a text's width and height lies before the point the app is given for it, by its alignment. */
const BEFORE: Readonly<Record<string, number>> = { center: 0.5, right: 1, middle: 0.5, bottom: 1 };

/**
 * `elements` as the app takes them. It makes every element anew from what it is given, and takes a text's place for the
 * point the text is aligned to; the editor's own elements (they have a `versionNonce`) say the corner instead. Given as
 * they are, each centered label would move up and to the left by half its size at every load.
 */
export function placed(elements: readonly Element[]): readonly Element[] {
	return elements.map((one) => {
		if (one.type !== "text" || one.versionNonce === undefined) return one;
		return {
			...one,
			x: number(one.x) + number(one.width) * (BEFORE[String(one.textAlign)] ?? 0),
			y: number(one.y) + number(one.height) * (BEFORE[String(one.verticalAlign)] ?? 0),
		};
	});
}

/** The most characters `listed` answers. */
const LISTED_MAX = 20_000;

/** The elements a line each (type, id, place, size, words), for the agent; what doesn't fit is counted. */
export function listed(elements: readonly Element[]): string {
	const lines: string[] = [];
	let size = 0;
	const shown = elements.filter((one) => one.type !== "cameraUpdate" && one.isDeleted !== true);
	for (const one of shown) {
		const label = (one.label as Element | undefined)?.text ?? one.text;
		const box = [one.x, one.y, one.width, one.height].map((side) => Math.round(number(side)));
		const words = typeof label === "string" ? ` ${JSON.stringify(label.slice(0, 200))}` : "";
		const line = `${String(one.type)} ${String(one.id)} at (${box[0]},${box[1]}) ${box[2]}x${box[3]}${words}`;
		size += line.length + 1;
		if (size > LISTED_MAX) return [...lines, `… and ${shown.length - lines.length} more`].join("\n");
		lines.push(line);
	}
	return lines.join("\n");
}
