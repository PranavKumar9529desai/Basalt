import { describe, expect, it } from "vitest";
import { settingScope, useSettingsStore } from "./settings-data";

// Mirrored from basalt-onboarding::validate::{IMPORT_KEYS, scope_of, DECLARED_SETS}.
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

// Mirrored from basalt-onboarding::validate::DECLARED_SETS, which must match
// the value unions in settings-data.ts DEFAULTS. Any drift means the importer
// accepts values the settings UI cannot represent (or vice versa).
const declaredSets: Record<string, readonly string[]> = {
  theme: ["dark", "light"],
  attachmentOrganization: [
    "flat",
    "by_note",
    "by_type",
    "by_date",
    "vault_root",
    "same_folder",
    "subfolder",
  ],
  newLinkFormat: ["wikilink", "markdown"],
  defaultNoteLocation: ["vault-root", "same-folder"],
  defaultViewMode: ["live-preview", "reading"],
  tabSize: ["2", "4", "tab"],
};

describe("Obsidian import scope contract", () => {
  it("routes every Rust importer target to the matching settings tier", () => {
    for (const [key, scope] of Object.entries(importScopes)) {
      expect(settingScope(key), key).toBe(scope);
    }
  });

  it("matches every Rust declared value set against the settings defaults", () => {
    const values = useSettingsStore.getState().values;
    expect(Object.keys(declaredSets).sort()).toEqual(
      ["attachmentOrganization", "defaultNoteLocation", "defaultViewMode", "newLinkFormat", "tabSize", "theme"],
    );
    for (const [key, allowed] of Object.entries(declaredSets)) {
      expect(new Set(allowed).size, key).toBe(allowed.length);
      // The shipped default must be importable, or the importer and the
      // settings UI disagree on the key's vocabulary.
      expect(allowed, key).toContain(String(values[key]));
    }
  });
});
