# GenUI

A plugin for Pi Roam that gives a session's agent two direct tools for the chat: `ask_form`, several questions in one card, and `show_chart`, a bar or line chart. What people see and do is in [docs/genui.md](../../docs/genui.md).

It keeps nothing of its own on the server: a form is a Pi Roam request, a chart is its call in the transcript, and a saved chart is a Pi Roam HTML widget.

## How a form waits

`ask_form` raises the request `genui.form` as the session's agents and parks its call (`kind: "sleep"`) on the request's settling, with the request's id as its checkpoint. When the call runs again it reads how the request settled and answers with that, so a restart meanwhile asks nothing twice. The request has `notice: false`: the call itself tells the agent. A call that is stopped withdraws its request. The answer is checked against the form on the server too (`checkAnswer`), whoever sends it.

What is filled in is a stored page slot by the request's id, gone once the request settles.

## How a chart is drawn

The tool checks the chart (`checkChart`) and keeps it in the call's details; the card draws it as SVG at its own width. Every colour is a CSS variable with a light and a dark value (`chart-colors.ts`), so the same markup works in the card and in a saved widget. The series' colours are in a fixed order picked to stay apart for colour-blind readers; a few are light on white, which is why the values are always one press away as a table.

## Files

- `contract.ts`, `contract.web.ts`, `messages.ts`, `plugin.ts`: a form, its answer and a chart, with their checks; the request; the tools' switches; the page slot; the words.
- `worker.ts`: the two tools and their prompt section.
- `server.ts`: the request type and the switches, served.
- `web.tsx`: the form, the cards and the settings page, registered.
- `form.tsx`: the form and what was sent.
- `chart-card.tsx`, `chart-figure.tsx`, `chart-colors.ts`, `scale.ts`: a chart's card, its drawing, colours and axis.
- `chart-widget.ts`: a chart as a page for a widget.
- `test/`: the checks and the axis (`contract`), the tools (`worker`), a form's way back on a real server (`e2e`), and the form and the chart in a real browser (`form`, `chart`).
