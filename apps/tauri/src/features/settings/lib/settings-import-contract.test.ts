import { describe, expect, it } from "vitest";
import { settingScope } from "./settings-data";

// Mirrored from basalt-onboarding::validate::IMPORT_KEYS + scope_of.
// Keep this contract in sync with the Rust importer; the Rust unit suite checks
// that every IMPORT_KEYS entry has a declared scope.
const importScopes = {
  theme: "app",
  accentColor: "app",
  fontSize: "app",
  fontFamily: "app",
  textFontFamily: "app",
  monospaceFontFamily: "app",
  attachmentFolder: "vault",
  attachmentOrganization: "vault",
  newLinkFormat: "vault",
  defaultNoteLocation: "vault",
  readableLineLength: "vault",
  strictLineBreaks: "vault",
  showLineNumbers: "vault",
  foldHeading: "vault",
  autoPairBrackets: "vault",
  vimMode: "vault",
  tabSize: "vault",
  defaultViewMode: "vault",
  dailyNotesFolder: "vault",
  dailyNoteDateFormat: "vault",
  dailyNoteTemplate: "vault",
  templateFolder: "vault",
  enabledPlugins: "vault",
} as const;

describe("Obsidian import scope contract", () => {
  it("routes every Rust importer target to the matching settings tier", () => {
    for (const [key, scope] of Object.entries(importScopes)) {
      expect(settingScope(key), key).toBe(scope);
    }
  });
});
