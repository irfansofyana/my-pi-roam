# Look

A flat, quiet look for the whole of Pi Roam's page: sidebar, chat, message box, requests, tabs, menus and settings, light and dark, on a computer and a phone. It changes how things look and where a few of them stand; what they do stays Pi Roam's and the other plugins' own.

Adapted from [`svensvx/pi-roam-modern-design`](https://github.com/svensvx/pi-roam-modern-design) by Sven Schnieders (MIT, [`licenses/`](licenses/pi-roam-modern-design.txt)), made to sit on this suite's Threads, Todos, Kanban and Artifacts.

## What it changes

- **Sidebar**: one flat fill, no bar or bold name on the chosen row, quiet headings, a search field without a border, and a foot with your name and the page's buttons in one row.
- **Chat**: the message you wrote in a soft bubble at the right, the answer as plain text, steps folded into one quiet line, thin table lines, and code in a light frame.
- **Message box**: one line that grows as you type, with **+** at its left and send or stop at its right.
- **The row below the box**: the folder, the machine and the branch at the left (a press on the folder is Pi Roam's own location button; on the branch it opens Changes), the model, its thinking level and the context meter at the right. A chat in no project says **Scratch folder**. The meter's popover also says what the session cost, by kind and by agent.
- **Requests**: a card in the chat marked **Needs your input**, the same yellow as the dot on its session in the sidebar.
- **Tabs and head**: one row, which moves up into the title bar of the desktop app.
- **Menus, sheets and settings**: the same corners, lines and fills.
- **Font**: Inter, served by the plugin itself; nothing is loaded from elsewhere.

## With the suite's other plugins

Threads' groups, rows and search, Todos' card and the frames around the groups in Memory, Learned skills and LiteLLM are styled from here, by their `data-*` names, so those plugins look as they always did where Look is off. Kanban (but for the outline of its filter and open card), Artifacts and Automations take their colors and font from Pi Roam's tokens, which Look sets.

## Turning it off

**Settings → Plugins → Look**, then Apply: the page is Pi Roam's own again. It stores nothing and has no server part.

## Files

| File | Role |
| --- | --- |
| `web.tsx` | The web facet: the stylesheet, the font, and the parts below |
| `look.css` | The look, in numbered sections: tokens first, then `data-*` names; never a hashed class name |
| `built-in.ts` | Takes a part of Pi Roam from the registry and wraps it, so its own behaviour stays |
| `message-box.tsx`, `request-card.tsx`, `rail-foot.tsx`, `head.tsx` | The wrapped parts |
| `footer.tsx`, `branch.ts` | The row below the box, the cost in the meter's popover, and the branch |
| `one-row.tsx` | Tabs in the title row, also in the desktop app's window |
| `waiting.tsx` | The dot of a session that waits for you, on the Projects tab |
| `fonts/`, `icons/`, `licenses/` | Inter (OFL), icons (Lucide, ISC) and the original design's licence (MIT) |
| `test/names.test.ts` | Every token and `data-*` name the look uses still exists |
| `test/look.test.tsx` | In a real browser: the row below the box, and the font |

## After an update of Pi Roam

A rule on a name that a new Pi Roam no longer has does nothing, and says nothing. Run `npm test` against the new version: `names.test.ts` lists the names that are gone.
