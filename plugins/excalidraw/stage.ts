// One drawing's app in its frame, and the page's side of the MCP Apps protocol with it (JSON-RPC by `postMessage`,
// modelcontextprotocol/ext-apps, 2026-01-26): the app says it is there, is given the drawing as it is written and then
// whole, and asks for three calls of its server, the whole window, or a link.
//
// A stage is no React component because its frame outlives them: a drawing starts above the message box while the agent
// writes it and moves to its call's place in the chat once the call is whole. `moveBefore` keeps a frame running through
// that; a browser without it loads the app again, which is then given the whole drawing (`#sync` on `initialized`).

import { type Element, elementsIn, framed, placed } from "./elements.ts";
import styles from "./excalidraw.module.css";
import { FRAME_SANDBOX } from "./frame.ts";

/** The calls the app makes of its own server; nothing else is passed on. */
const APP_CALLS = ["read_checkpoint", "save_checkpoint", "export_to_excalidraw"] as const;

/** A call the app makes (see `APP_CALLS`). */
export type AppCall = (typeof APP_CALLS)[number];

/** What a stage asks of the page around it. */
export type StageOwner = {
	/** An address of the app's page, good for one load. */
	address(): Promise<string>;
	/** Shows how far it is: its app is loading, listens, or can't be loaded (why). */
	state(state: StageState): void;
	/** Answers call `name` with its text; a rejection is told to the app as the call's failure. */
	call(name: AppCall, args: Readonly<Record<string, unknown>>, stage: Stage): Promise<string>;
	/** Keeps the words for what the person changed. */
	changed(words: string, stage: Stage): void;
	/** Asks the person whether to open `url`. */
	link(url: string): void;
	/** Whether the drawing has the whole window now. */
	whole(whole: boolean): void;
};

/** How far a stage is (see `StageOwner.state`). */
export type StageState = "loading" | "listening" | { readonly failed: string };

type Message = {
	readonly id?: unknown;
	readonly method?: unknown;
	readonly params?: Readonly<Record<string, unknown>>;
};

/** How long a closed drawing's app stays, out of sight: it saves the last change two seconds after it was made. */
const SAVING_MS = 4_000;

/** A parent that may take an element in without its frame loading again (newer browsers). */
type Mover = HTMLElement & { moveBefore?(node: Node, before: Node | null): void };

/** One drawing's app (see the file's head). */
export class Stage {
	/** Names this showing of the drawing: a person's changes in it are one entry. */
	readonly view = crypto.randomUUID();
	/** The frame and the bar under it; what `place` moves. */
	readonly root = document.createElement("div");
	/** Where the page draws what belongs to the drawing: a link to confirm, Done. */
	readonly bar = document.createElement("div");
	#owner: StageOwner | undefined;
	/** Whether the app's page is still to be asked for: the frame is new, or moved in a way that ended it. */
	#unloaded = true;
	readonly #frame = document.createElement("iframe");
	readonly #resized = new ResizeObserver(() => this.#context());
	/** Whether the app listens: nothing is posted before (the protocol's rule). */
	#listening = false;
	#elements = "";
	#final = false;
	#drawing: string | undefined;
	#whole = false;
	#changedAt = 0;

	constructor(title: string) {
		this.root.className = styles.stage ?? "";
		this.root.dataset.excalidrawStage = "";
		this.bar.className = styles.bar ?? "";
		this.#frame.className = styles.frame ?? "";
		this.#frame.title = title;
		this.#frame.referrerPolicy = "no-referrer";
		// The route's policy sandboxes it too; the attribute keeps it so should a proxy drop the header.
		this.#frame.setAttribute("sandbox", FRAME_SANDBOX);
		this.#frame.allow = "clipboard-write";
		this.root.append(this.#frame, this.bar);
		window.addEventListener("message", this.#heard);
		window.addEventListener("keydown", this.#pressed);
	}

	/** The page around it, which changes as the drawing moves; its app is loaded once there is one. */
	get owner(): StageOwner | undefined {
		return this.#owner;
	}

	set owner(owner: StageOwner | undefined) {
		this.#owner = owner;
		if (this.#unloaded) this.#load();
		else owner?.state(this.#listening ? "listening" : "loading");
	}

	#load(): void {
		const owner = this.#owner;
		if (owner === undefined) return;
		this.#unloaded = false;
		owner.state("loading");
		owner.address().then(
			(url) => {
				this.#frame.src = url;
			},
			(error: unknown) => {
				this.#unloaded = true;
				this.#owner?.state({ failed: error instanceof Error ? error.message : String(error) });
			},
		);
	}

	/** Puts the drawing into `parent`. */
	place(parent: HTMLElement): void {
		if (this.root.parentElement === parent) return;
		const mover = parent as Mover;
		if (this.root.isConnected && parent.isConnected && mover.moveBefore !== undefined)
			mover.moveBefore(this.root, null);
		else {
			// A frame moved so loads again, and its address was good for once. It is told everything once it listens.
			const loaded = this.#frame.hasAttribute("src");
			this.#listening = false;
			this.#frame.removeAttribute("src");
			parent.append(this.root);
			if (loaded) {
				this.#unloaded = true;
				this.#load();
			}
		}
	}

	/** Shows `elements` (JSON text, cut anywhere while `final` is false). */
	draw(elements: string, final: boolean): void {
		if (this.#final || (elements === this.#elements && !final)) return;
		this.#elements = elements;
		this.#final = final;
		this.#sync();
	}

	/** Tells the app its drawing is kept as `id`: from then on it saves what the person changes. */
	keptAs(id: string): void {
		if (this.#drawing === id) return;
		this.#drawing = id;
		if (this.#listening && this.#final) this.#result();
	}

	/** The id the drawing is kept as, once it is. */
	get drawing(): string | undefined {
		return this.#drawing;
	}

	/** Gives the drawing the whole window, or takes it back into its place. */
	setWhole(whole: boolean): void {
		if (whole === this.#whole) return;
		this.#whole = whole;
		// The top layer: over everything, whatever the drawing is inside of, without moving it in the page.
		if (whole) {
			this.root.popover = "manual";
			this.root.showPopover();
			this.#resized.observe(this.#frame);
			this.#frame.focus();
		} else {
			this.#resized.disconnect();
			this.root.hidePopover();
			this.root.popover = null;
			this.#changedAt = Date.now();
		}
		this.#context();
		this.owner?.whole(whole);
	}

	/** Ends it. A drawing changed just now stays a moment, out of sight, until its app has saved it. */
	end(): void {
		if (this.#whole) this.setWhole(false);
		const mover = document.body as Mover;
		if (Date.now() - this.#changedAt < SAVING_MS && this.root.isConnected && mover.moveBefore !== undefined) {
			this.root.classList.add(styles.saving ?? "");
			this.root.inert = true;
			mover.moveBefore(this.root, null);
			setTimeout(() => this.#remove(), SAVING_MS);
		} else this.#remove();
	}

	#remove(): void {
		this.#resized.disconnect();
		window.removeEventListener("message", this.#heard);
		window.removeEventListener("keydown", this.#pressed);
		this.root.remove();
	}

	#post(message: object): void {
		// The frame's origin is opaque, so no origin names it; only this frame's window gets the message.
		this.#frame.contentWindow?.postMessage({ jsonrpc: "2.0", ...message }, "*");
	}

	/** Tells the app the drawing so far. */
	#sync(): void {
		if (!this.#listening || this.#elements === "") return;
		const params = { arguments: { elements: this.#elements } };
		this.#post({ method: `ui/notifications/tool-input${this.#final ? "" : "-partial"}`, params });
		if (this.#final && this.#drawing !== undefined) this.#result();
	}

	#result(): void {
		const params = { content: [], structuredContent: { checkpointId: this.#drawing } };
		this.#post({ method: "ui/notifications/tool-result", params });
	}

	#hostContext(): object {
		const { clientWidth: width, clientHeight: height } = this.#frame;
		return {
			// The app draws dark lines on nothing: the frame is white in both themes.
			theme: "light",
			displayMode: this.#whole ? "fullscreen" : "inline",
			availableDisplayModes: ["inline", "fullscreen"],
			containerDimensions: { width, height },
		};
	}

	#context(): void {
		if (this.#listening) this.#post({ method: "ui/notifications/host-context-changed", params: this.#hostContext() });
	}

	#pressed = (event: KeyboardEvent): void => {
		if (event.key !== "Escape" || !this.#whole) return;
		event.preventDefault();
		this.setWhole(false);
	};

	/** A message from this drawing's own frame, and no other. What it holds is outside data. */
	#heard = (event: MessageEvent): void => {
		if (event.source === null || event.source !== this.#frame.contentWindow) return;
		const message = event.data as Message | null;
		if (typeof message !== "object" || message === null || typeof message.method !== "string") return;
		const { id, method } = message;
		const params = message.params ?? {};
		if (id === undefined) {
			if (method === "ui/notifications/initialized") {
				this.#listening = true;
				this.#owner?.state("listening");
				this.#sync();
			}
			return;
		}
		const answer = (result: object) => this.#post({ id, result });
		switch (method) {
			case "ui/initialize":
				// Said again by a frame that loaded again.
				this.#listening = false;
				answer({
					protocolVersion: params.protocolVersion,
					hostInfo: { name: "Pi Roam", version: "1.0.0" },
					hostCapabilities: { openLinks: {}, serverTools: {}, logging: {}, updateModelContext: { text: {} } },
					hostContext: this.#hostContext(),
				});
				return;
			case "ping":
				answer({});
				return;
			case "ui/request-display-mode":
				this.setWhole(params.mode === "fullscreen");
				answer({ mode: this.#whole ? "fullscreen" : "inline" });
				return;
			case "ui/open-link":
				if (typeof params.url === "string" && /^https?:\/\//i.test(params.url) && URL.canParse(params.url))
					this.owner?.link(new URL(params.url).href);
				answer({});
				return;
			case "ui/update-model-context":
				this.owner?.changed(wordsIn(params.content), this);
				answer({});
				return;
			case "tools/call":
				void this.#call(params).then(answer);
				return;
			default:
				this.#post({ id, error: { code: -32601, message: "Not supported" } });
		}
	};

	async #call(params: Readonly<Record<string, unknown>>): Promise<object> {
		const failed = (text: string) => ({ content: [{ type: "text", text }], isError: true });
		const name = APP_CALLS.find((one) => one === params.name);
		const args = params.arguments;
		if (name === undefined || typeof args !== "object" || args === null || this.owner === undefined)
			return failed("Not supported");
		try {
			const text = await this.owner.call(name, args as Readonly<Record<string, unknown>>, this);
			return { content: [{ type: "text", text }] };
		} catch (error) {
			return failed(error instanceof Error ? error.message : String(error));
		}
	}

	/** Takes what the person changed as the drawing to show should the frame load again. */
	saved(elements: string): void {
		this.#changedAt = Date.now();
		this.#elements = shownWhole(elements);
	}
}

/** Kept elements as the app is given them: with a camera when they have none (`framed`), their texts `placed`. */
export function shownWhole(elements: string): string {
	const kept: readonly Element[] | undefined = elementsIn(elements);
	return kept === undefined ? elements : JSON.stringify(placed(framed(kept)));
}

/** The text of a message's content parts. */
function wordsIn(content: unknown): string {
	if (!Array.isArray(content)) return "";
	return content
		.flatMap((part: unknown) => {
			const { type, text } = (part ?? {}) as { readonly type?: unknown; readonly text?: unknown };
			return type === "text" && typeof text === "string" ? [text] : [];
		})
		.join("\n");
}

/** The drawings being written, by their call's id: the call's card takes its own from here (`drawing-card.tsx`). */
export const LIVE = new Map<string, Stage>();
