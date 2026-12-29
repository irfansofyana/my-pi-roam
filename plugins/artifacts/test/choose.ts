/** Picks `value` in a native list, as a person does: its popup is the browser's own, out of a test's reach. */
export function choose(list: Element, value: string): void {
	(list as HTMLSelectElement).value = value;
	list.dispatchEvent(new Event("change", { bubbles: true }));
}
