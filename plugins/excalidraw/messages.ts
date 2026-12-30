// The Excalidraw plugin's texts people read: a drawing's card in the chat, its bar while it is edited, the switch.

import { excalidrawPlugin } from "./plugin.ts";

/** The Excalidraw plugin's texts, by key. */
export const messages = excalidrawPlugin.messages({
	en: {
		tickRead: "See the drawings",
		tickWrite: "Draw and edit",
		toolsTitle: "Excalidraw",
		toolsNote:
			"Agents can draw hand-drawn diagrams in the chat. Drawings are sent to Excalidraw's server at mcp.excalidraw.com.",
		toolsHidden: "Disabled here: agents here and below can't draw with Excalidraw.",
		toolDraw: "Draw with Excalidraw",
		toolDrawLine: "Draw a diagram in the chat, and carry on from what you changed in it.",
		drawing: "Excalidraw drawing",
		loading: "Loading the drawing…",
		notLoaded: "This drawing can't be loaded. Reload the page to try again.",
		unavailable: "This drawing can't be shown: its call was kept only in part.",
		noSignIn: "Sign in as a person to see this drawing.",
		done: "Done",
		openLink: "Open this address?",
		open: "Open",
		cancel: "Cancel",
		notAllowed: "You can look at this drawing, not change it.",
		// The tools' lines in the transcript
		cardDrew: "Drew a diagram",
		cardDrawing: "Drawing a diagram",
		cardDrewFirst: (count: number) => (count === 1 ? "Drew a diagram" : `Drew ${count} diagrams`),
		cardDrewLater: (count: number) => (count === 1 ? "drew a diagram" : `drew ${count} diagrams`),
		cardGuide: "Read how to draw with Excalidraw",
		cardGuideRunning: "Reading how to draw with Excalidraw",
		cardEdits: "Looked at a drawing's changes",
		cardEditsRunning: "Looking at a drawing's changes",
	},
});
