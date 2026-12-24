import { isMacUserAgent } from "@workspace/utils/pure";
import { parseBinding } from "./hotkey-grammar";
import type { ParsedHotkey } from "./types";
export type { ParsedHotkey };

/** Parse a hotkey into the grammar's normalised binding. */
export function parseHotkey(hotkey: string, isMac?: boolean): ParsedHotkey {
  return parseBinding(hotkey, isMac ?? isMacUserAgent());
}
