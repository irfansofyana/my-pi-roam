// The Mermaid Studio plugin's texts people read: its titles, toolbars, templates gallery, side pane and cards.

import { mermaidStudioPlugin } from "./plugin.ts";

/** The Mermaid Studio plugin's texts, by key. */
export const messages = mermaidStudioPlugin.messages({
	en: {
		kindTitle: "Mermaid diagram",
		view: "Studio",
		tickRead: "Read",
		tickWrite: "Edit",
		studioTitle: "Mermaid Studio",
		// Modes
		modeDiagram: "Diagram",
		modeSplit: "Split",
		modeCode: "Code",
		// Panels
		codeLabel: "Code",
		previewLabel: "Preview",
		lines: (count: number) => (count === 1 ? "1 line" : `${count} lines`),
		// Actions
		copyDiagram: "Copy diagram",
		copyCode: "Copy code",
		copied: "Copied",
		copyFailed: "Couldn't copy",
		download: "Download",
		downloadSvg: "SVG image",
		downloadPng: "PNG image",
		downloadMmd: "Mermaid source (.mmd)",
		templates: "Templates",
		replaceTemplate: (title: string) => `Replace the code with the "${title}" template?`,
		replace: "Replace",
		cancel: "Cancel",
		zoomIn: "Zoom in",
		zoomOut: "Zoom out",
		zoomReset: "Reset zoom",
		fullscreen: "Fullscreen",
		exitFullscreen: "Exit fullscreen",
		// States and notes
		startTitle: "Start from a template",
		startHint: "Pick a template to get going, then edit the Mermaid code in the editor.",
		empty: "Write Mermaid code, or start from a template.",
		readOnly: "View only",
		editorLabel: "Mermaid code",
		diagramLabel: "Rendered diagram",
		diagramError: "Mermaid could not draw this — its source is shown instead.",
		// Side pane
		paneTitle: "Mermaid",
		pickTitle: "Mermaid Studio",
		pickHint: "Pick a diagram to draw it beside the chat.",
		noDiagrams: "No diagrams yet — make one to start.",
		newDiagram: "New diagram",
		newDiagramName: "Untitled diagram",
		backToList: "All diagrams",
		more: "More",
		rename: "Rename",
		renameDiagram: "Diagram name",
		deleteDiagram: "Delete",
		confirmDelete: (name: string) => `Delete “${name}”? This can't be undone.`,
		loading: "Loading…",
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
		cardTitle: "Mermaid diagram",
	},
});
