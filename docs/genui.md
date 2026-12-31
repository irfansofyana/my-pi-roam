# GenUI

Forms and charts an agent puts in the chat, as cards of the page itself.

## Forms

When an agent needs several things from you at once, it asks with one form instead of a string of questions: pick one, pick several, text, a number, yes or no. The option it would pick is marked **Recommended**; nothing is picked for you, but **Use the recommended** picks them all where you have not chosen yet. **Send** works once every field that isn't optional is filled, and "Anything else?" is there for what the form didn't ask.

- The agent waits for the form, also over a restart, and goes on with your answers. **Skip** tells it to go on without them. Stopping the agent takes the form back.
- The form is in the chat and in the Inbox. What you filled in stays while you look at another session or load the page again, on the same device.
- By keyboard: a number picks that option of the question you are in, and Ctrl or ⌘ with Enter sends, or goes to the first question that still needs an answer.
- **A message you type while a form is open waits until the form is sent or skipped**; it shows as queued. To say something right away, use "Anything else?" or Skip.

A single question still comes through Pi Roam's own `ask`.

## Charts

Bars (up to 24) and lines (up to 60 points), with up to 6 series, in light and dark. Point at a line, or use the arrow keys, to read its values. **Table** shows every value. A missing value breaks a line rather than being drawn through.

**Save as widget** keeps the chart as one of Pi Roam's own HTML widgets in the session, where the agent can go on with it and where the [Artifacts](artifacts.md) library lists it. The widget is a picture of the chart with its table; it doesn't follow new numbers by itself.

## What it leaves to Pi Roam

| For | Use |
| --- | --- |
| One question | Pi Roam's `ask` |
| Several questions at once | a GenUI form |
| Numbers read once, in an answer | a GenUI chart |
| A dashboard, or a tool people keep and use together | a Pi Roam HTML widget |
| A report or notes | a Pi Roam document |

Cards for a Kanban board are proposed by [Kanban](kanban.md) itself.

## Settings

**Settings → Agent tools → GenUI** switches forms or charts off, here and below.

How it works and its files: [`plugins/genui/README.md`](../plugins/genui/README.md).
