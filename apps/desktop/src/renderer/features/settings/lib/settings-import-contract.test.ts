import { describe, expect, it } from "vitest";
import {
  SETTINGS_DEFAULTS,
  SETTINGS_SCHEMA,
  type SettingsKey,
} from "../../../../../../../packages/platform/src/generated/settings-schema.generated";
import { settingScope, useSettingsStore } from "./settings-data";

// Keys accepted by basalt-onboarding::validate::IMPORT_KEYS. The scope of
// each is derived from the canonical Rust-generated schema — never mirrored
// in a second hand-maintained map.
const importKeys = [
  "theme",
  "accentColor",
  "fontSize",
  "fontFamily",
  "textFontFamily",
  "monospaceFontFamily",
  "attachmentFolder",
  "attachmentOrganization",
  "newLinkFormat",
  "defaultNoteLocation",
  "readableLineLength",
  "strictLineBreaks",
  "showLineNumbers",
  "foldHeading",
  "autoPairBrackets",
  "vimMode",
  "tabSize",
  "defaultViewMode",
  "dailyNotesFolder",
  "dailyNoteDateFormat",
  "dailyNoteTemplate",
  "templateFolder",
  "enabledPlugins",
] as const;

// Mirrored from basalt-onboarding::validate::DECLARED_SETS. The defaults and
// value sets are checked against the generated schema so importer vocabulary
// and the canonical defaults cannot drift.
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
  it("maps every Rust importer target to the canonical generated schema", () => {
    for (const key of importKeys) {
      expect(SETTINGS_SCHEMA[key as SettingsKey], key).toBeDefined();
      expect(settingScope(key), key).toBe(
        SETTINGS_SCHEMA[key as SettingsKey].scope,
      );
    }
  });

  it("matches every Rust declared value set against generated schema defaults", () => {
    expect(Object.keys(declaredSets).sort()).toEqual([
      "attachmentOrganization",
      "defaultNoteLocation",
      "defaultViewMode",
      "newLinkFormat",
      "tabSize",
      "theme",
    ]);
    const storeDefaults = useSettingsStore.getState().values;
    for (const [key, allowed] of Object.entries(declaredSets)) {
      expect(new Set(allowed).size, key).toBe(allowed.length);
      const generatedDefault = SETTINGS_DEFAULTS[key as SettingsKey];
      expect(generatedDefault, key).toBe(storeDefaults[key]);
      expect(allowed, key).toContain(String(generatedDefault));
    }
  });
});
