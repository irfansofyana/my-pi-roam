// The rail's screen: one list per rail, kept across navigation (the rail stays mounted), so a move in the app opens no
// new list.
import { threadsPlugin } from "./plugin.ts";

/** The screen the rail's lists belong to. */
export const RAIL_SCREEN = { screen: threadsPlugin.id("rail") } as const;
