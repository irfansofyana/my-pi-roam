// The Mermaid Studio plugin's texts people read: its titles, its buttons and notes, its rail section and its cards.

import { mermaidStudioPlugin } from "./plugin.ts";

/** The Mermaid Studio plugin's texts, by key. */
export const messages = mermaidStudioPlugin.messages({
	en: {
		kindTitle: "Mermaid diagram",
		view: "Studio",
		tickRead: "Read",
		tickWrite: "Edit",
		// Modes
		modeDiagram: "Diagram",
		modeSplit: "Split",
		modeCode: "Code",
		// Toolbar
		copyDiagram: "Copy diagram",
		copyCode: "Copy code",
		copied: "Copied",
		copyFailed: "Couldn't copy",
		download: "Download",
		downloadSvg: "SVG",
		downloadPng: "PNG",
		downloadMmd: ".mmd",
		templates: "Templates",
		hideTemplates: "Hide templates",
		replaceTemplate: (title: string) => `Replace the code with the "${title}" template?`,
		replace: "Replace",
		cancel: "Cancel",
		zoomIn: "Zoom in",
		zoomOut: "Zoom out",
		zoomReset: "Reset zoom",
		fullscreen: "Fullscreen",
		exitFullscreen: "Exit fullscreen",
		// Notes
		empty: "Start from a template, or write Mermaid code in Code.",
		readOnly: "View only",
		editorLabel: "Mermaid code",
		diagramLabel: "Rendered diagram",
		diagramError: "Mermaid couldn't draw this:",
		// Rail section
		railTitle: "Mermaid",
		newDiagram: "New diagram",
		newDiagramName: "Untitled diagram",
		loading: "Loading…",
		// Side pane
		paneTitle: "Mermaid",
		pickTitle: "Mermaid diagrams",
		pickHint: "Pick a diagram to draw, or make a new one.",
		noDiagrams: "No diagrams yet.",
		backToList: "All diagrams",
		// Cards
		cardRendered: "Rendered a Mermaid diagram",
		cardRendering: "Rendering a Mermaid diagram",
		cardMade: "Made a Mermaid diagram",
		cardMaking: "Making a Mermaid diagram",
		cardWrote: "Updated a Mermaid diagram",
		cardWriting: "Updating a Mermaid diagram",
		cardRead: "Read a Mermaid diagram",
		cardReading: "Reading a Mermaid diagram",
		cardEdited: "Edited a Mermaid diagram",
		cardEditing: "Editing a Mermaid diagram",
	},
});
