# Look

How the whole page looks: a flat sidebar, a calm chat, a one-line message box with the folder, branch, model and context below it, and Inter as the font. [`plugins/look/README.md`](../plugins/look/README.md) says what it changes and which file does it; this page says how it is built and how to change it.

## How it is built

1. **Tokens first.** `look.css` sets Pi Roam's own design tokens (fills, lines, text colors, corners, font). Everything that uses them follows, the suite's own plugins included.
2. **Then names.** Where a token isn't enough, a rule names a part by its `data-*` attribute, inside `:root:root:root:root` so that it wins over the page's own styles. Class names are hashed at each build, so none is used.
3. **Then parts.** Few things need other markup: the row below the message box, the rail's foot, the request card's frame and the title row. These wrap Pi Roam's component and keep what it does (`built-in.ts`), except the footer and the screen's title, which are replaced.

Threads marks its Projects tab with `data-threads-tree`, so the look's rules for the coding app's rail hold there too.

## Changing it

- **A color, line or corner**: the `--look-*` values at the top of `look.css`, light and dark.
- **A part of one of our plugins**: section 12 of `look.css`, not that plugin's own styles, unless it should also change with the look off.
- **Another font**: put it in `fonts/` with its licence and change `@font-face` in `look.css` and the name in `web.tsx`.

## Limits

- It relies on names Pi Roam doesn't promise to keep. `npm test` says which ones an update removed.
- The cost in the context meter's popover, and the tabs in the title row, reach into parts Pi Roam gives no official place for.
