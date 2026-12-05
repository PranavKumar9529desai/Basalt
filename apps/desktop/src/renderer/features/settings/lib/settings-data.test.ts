import { afterEach, describe, expect, it } from "vitest";
import { normalizePasteMediaFetch } from "@workspace/views";
import { APPEARANCE_SPECS } from "./specs/appearance";
import { FILES_LINKS_SPECS } from "./specs/filesLinks";
import { initSettings, mergeSettings, useSettingsStore } from "./settings-data";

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
      "accentColor",
      "fontFamily",
      "textFontFamily",
      "monospaceFontFamily",
      "fontSize",
      "zoomLevel",
      "language",
      "autoUpdates",
      "earlyAccess",
      "spellcheck",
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

describe("pasteMediaFetch setting (#294)", () => {
  const original = useSettingsStore.getState().values;

  afterEach(() => {
    useSettingsStore.setState({ values: original });
  });

  it("defaults to 'all' and normalizes legacy booleans and string modes", () => {
    initSettings({});
    expect(useSettingsStore.getState().values.pasteMediaFetch).toBe("all");

    initSettings({ pasteMediaFetch: true });
    expect(useSettingsStore.getState().values.pasteMediaFetch).toBe("all");

    initSettings({ pasteMediaFetch: false });
    expect(useSettingsStore.getState().values.pasteMediaFetch).toBe("off");

    initSettings({ pasteMediaFetch: "ai-only" });
    expect(useSettingsStore.getState().values.pasteMediaFetch).toBe("ai-only");

    mergeSettings({ pasteMediaFetch: "off" });
    expect(useSettingsStore.getState().values.pasteMediaFetch).toBe("off");
  });

  it("normalizePasteMediaFetch maps legacy booleans, valid strings, and unknown values", () => {
    expect(normalizePasteMediaFetch(true)).toBe("all");
    expect(normalizePasteMediaFetch(false)).toBe("off");
    expect(normalizePasteMediaFetch("all")).toBe("all");
    expect(normalizePasteMediaFetch("ai-only")).toBe("ai-only");
    expect(normalizePasteMediaFetch("off")).toBe("off");
    expect(normalizePasteMediaFetch(undefined)).toBe("all");
    expect(normalizePasteMediaFetch("invalid")).toBe("all");
  });

  it("exposes pasteMediaFetch as a dropdown with All HTTPS hosts, AI chats only, and Off", () => {
    const spec = FILES_LINKS_SPECS.find((s) => s.key === "pasteMediaFetch");
    expect(spec?.type).toBe("dropdown");
    expect(spec?.options).toEqual([
      { label: "All HTTPS hosts", value: "all" },
      { label: "AI chats only", value: "ai-only" },
      { label: "Off", value: "off" },
    ]);
  });
});
