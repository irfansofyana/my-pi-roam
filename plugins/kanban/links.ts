// Where the plugin's links go: always into the coding app, so the rail with the sessions stays beside what opens. A link
// that names a view alone draws it on the whole page, and one to a session stays in the app it was pressed in.

import { CodingApp } from "@earendil-works/pi-roam/v1/coding";

/** In the coding app. */
export const IN_CODING = { kind: "app", app: CodingApp } as const;

/** In the coding app, a board with `card` open. */
export const cardInCoding = (card: string) => ({ ...IN_CODING, piece: ["card", card] }) as const;

/** In the coding app, the target's Settings (the app's own piece for them). */
export const SETTINGS_IN_CODING = { ...IN_CODING, piece: ["~settings"] } as const;
