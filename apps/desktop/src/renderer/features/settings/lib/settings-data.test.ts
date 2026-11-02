import { afterEach, describe, expect, it } from "vitest";
import { APPEARANCE_SPECS } from "./specs/appearance";
import { initSettings, useSettingsStore } from "./settings-data";

describe("appearance font settings", () => {
  const originalValues = useSettingsStore.getState().values;

  afterEach(() => {
    useSettingsStore.setState({ values: originalValues });
  });

  it("keeps saved interface fonts and defaults the added font roles", () => {
    initSettings({ fontFamily: "Legacy Interface Family" });

    const values = useSettingsStore.getState().values;
    expect(values.fontFamily).toBe("Legacy Interface Family");
    expect(values.textFontFamily).toBe("");
    expect(values.monospaceFontFamily).toBe("");

    expect(
      APPEARANCE_SPECS.filter((spec) => spec.type === "font").map(
        ({ key, name }) => [key, name],
      ),
    ).toEqual([
      ["fontFamily", "Interface font"],
      ["textFontFamily", "Text font"],
      ["monospaceFontFamily", "Monospace font"],
    ]);
  });
});
describe("settings scope (ADR-030 §6 Tier 2)", () => {
  const original = useSettingsStore.getState().values;

  afterEach(() => {
    useSettingsStore.setState({ values: original });
  });

  it("classifies unknown and app-lifecycle keys as app-scoped", async () => {
    const { settingScope } = await import("./settings-data");
    for (const key of [
      "theme",
      "themeTransitionShape",
      "tabClickOpenBehavior",
      "accentColor",
      "fontFamily",
      "textFontFamily",
      "monospaceFontFamily",
      "fontSize",
      "zoomLevel",
      "language",
      "autoUpdates",
      "earlyAccess",
      "misspelledKey",
    ]) {
      expect(settingScope(key)).toBe("app");
    }
  });

  it("classifies vault-scoped keys Obsidian keeps in the vault", async () => {
    const { settingScope } = await import("./settings-data");
    for (const key of [
      "attachmentFolder",
      "attachmentOrganization",
      "attachmentNaming",
      "renameAttachmentsWithNote",
      "newLinkFormat",
      "defaultNoteLocation",
      "readableLineLength",
      "strictLineBreaks",
      "showLineNumbers",
      "foldHeading",
      "autoPairBrackets",
      "vimMode",
      "tabSize",
      "tabWidth",
      "defaultViewMode",
      "defaultViewModeNote",
      "fileSortOrder",
      "autoRevealActiveFile",
      "dailyNotesFolder",
      "dailyNoteDateFormat",
      "dailyNoteTemplate",
      "templateFolder",
      "weeklyNotesEnabled",
      "enabledPlugins",
    ]) {
      expect(settingScope(key)).toBe("vault");
    }
  });

  it("merges global then vault, vault winning per key", () => {
    initSettings({ theme: "nord" }, { theme: "dracula", templateFolder: "T" });
    const values = useSettingsStore.getState().values;
    expect(values.theme).toBe("dracula");
    expect(values.templateFolder).toBe("T");
    expect(values.attachmentFolder).toBe("_attachments");
  });
});
