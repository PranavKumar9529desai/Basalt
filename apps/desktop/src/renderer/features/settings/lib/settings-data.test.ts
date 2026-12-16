import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizePasteMediaFetch } from "@workspace/views";
import { APPEARANCE_SPECS } from "./specs/appearance";
import { FILES_LINKS_SPECS } from "./specs/filesLinks";
import {
  bindSettingsClient,
  mergeSettings,
  setSetting,
  useSettingsStore,
} from "./settings-data";

describe("appearance font settings", () => {
  const originalValues = useSettingsStore.getState().values;

  afterEach(() => {
    useSettingsStore.setState({ values: originalValues });
  });

  it("keeps saved interface fonts and defaults the added font roles", () => {
    mergeSettings({ fontFamily: "Legacy Interface Family" });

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
    mergeSettings({ theme: "dracula", templateFolder: "T" });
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
    mergeSettings({});
    expect(useSettingsStore.getState().values.pasteMediaFetch).toBe("all");

    mergeSettings({ pasteMediaFetch: true });
    expect(useSettingsStore.getState().values.pasteMediaFetch).toBe("all");

    mergeSettings({ pasteMediaFetch: false });
    expect(useSettingsStore.getState().values.pasteMediaFetch).toBe("off");

    mergeSettings({ pasteMediaFetch: "ai-only" });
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

describe("authoritative SettingsClient projection", () => {
  const originalValues = useSettingsStore.getState().values;
  let unbind: (() => void) | undefined;

  afterEach(() => {
    unbind?.();
    unbind = undefined;
    useSettingsStore.setState({ values: originalValues });
    vi.restoreAllMocks();
  });

  async function makeClient(initial: Record<string, unknown>) {
    const [{ SettingsClient }, { EventBus }, { createFakeTransport }] =
      await Promise.all([
        import("../../../shared/app/SettingsClient"),
        import("../../../shared/app/EventBus"),
        import("../../../shared/app/testing"),
      ]);
    const transport = createFakeTransport();
    const events = new EventBus();
    const client = new SettingsClient(transport, events, initial);
    return { client, events, transport };
  }

  it("lands set() locally and emits synchronously, before the persist resolves", async () => {
    const { client, events, transport } = await makeClient({ theme: "dark" });
    unbind = bindSettingsClient(client);
    const seen: unknown[] = [];
    events.on("settings:changed", (payload) => seen.push(payload));
    let resolvePersist: (() => void) | undefined;
    transport.setResult(
      "set_setting",
      () =>
        new Promise<void>((resolve) => {
          resolvePersist = () => resolve();
        }),
    );

    const pending = client.set("theme", "light");

    expect(client.get("theme")).toBe("light");
    expect(useSettingsStore.getState().values.theme).toBe("light");
    expect(seen).toEqual([{ key: "theme", value: "light" }]);

    resolvePersist?.();
    await pending;
    expect(transport.callsTo("set_setting")).toHaveLength(1);
  });

  it("rolls back locally and in the projection when set_setting rejects", async () => {
    const { client, events, transport } = await makeClient({ theme: "dark" });
    unbind = bindSettingsClient(client);
    const seen: unknown[] = [];
    events.on("settings:changed", (payload) => seen.push(payload));
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    transport.setResult("set_setting", () => {
      throw new Error("persist failed");
    });

    await expect(client.set("theme", "solarized")).rejects.toThrow(
      "persist failed",
    );

    expect(client.get("theme")).toBe("dark");
    expect(useSettingsStore.getState().values.theme).toBe("dark");
    expect(seen).toEqual([
      { key: "theme", value: "solarized" },
      { key: "theme", value: "dark" },
    ]);
    expect(errorSpy).toHaveBeenCalled();
  });

  it("setSetting writes through the bound client once and projects the rollback", async () => {
    const { client, transport } = await makeClient({ theme: "dark" });
    unbind = bindSettingsClient(client);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    transport.setResult("set_setting", () => {
      throw new Error("persist failed");
    });

    setSetting("theme", "light");
    expect(useSettingsStore.getState().values.theme).toBe("light");

    await vi.waitFor(() => {
      expect(useSettingsStore.getState().values.theme).toBe("dark");
    });
    expect(client.get("theme")).toBe("dark");
    expect(transport.callsTo("set_setting").map((call) => call.args)).toEqual([
      { key: "theme", value: "light" },
    ]);
  });

  it("bind seeds merged defaults under client values and stops projecting after dispose", async () => {
    const { client } = await makeClient({ theme: "dracula", fontSize: 20 });
    useSettingsStore.setState({
      values: { ...originalValues, theme: "dark", fontSize: 14 },
    });
    unbind = bindSettingsClient(client);

    const values = useSettingsStore.getState().values;
    expect(values.theme).toBe("dracula");
    expect(values.fontSize).toBe(20);
    expect(values.zoomLevel).toBe(100);
    expect(client.get("zoomLevel")).toBe(100);

    await client.set("accentColor", "#336699");
    expect(useSettingsStore.getState().values.accentColor).toBe("#336699");

    unbind?.();
    unbind = undefined;
    await client.set("accentColor", "#000000");
    expect(useSettingsStore.getState().values.accentColor).toBe("#336699");
  });

  it("bind ignores pre-bind mirror values; the client is the sole source", async () => {
    const { client } = await makeClient({ theme: "dracula" });
    useSettingsStore.setState({
      values: { ...originalValues, theme: "solarized", accentColor: "#123456" },
    });

    unbind = bindSettingsClient(client);

    expect(client.get("theme")).toBe("dracula");
    expect(useSettingsStore.getState().values.theme).toBe("dracula");
    // A store-only pre-bind value stays out of the owner.
    expect(client.get("accentColor")).toBe("");
    expect(useSettingsStore.getState().values.accentColor).toBe("");
  });

  it("applyAll emits only changed keys, projects them, and skips persist", async () => {
    const { client, events, transport } = await makeClient({
      theme: "dark",
      fontSize: 20,
    });
    unbind = bindSettingsClient(client);
    const seen: unknown[] = [];
    events.on("settings:changed", (payload) => seen.push(payload));

    client.applyAll({ theme: "dark", language: "fr" });

    expect(seen).toEqual([{ key: "language", value: "fr" }]);
    expect(client.get("language")).toBe("fr");
    expect(useSettingsStore.getState().values.language).toBe("fr");
    expect(useSettingsStore.getState().values.theme).toBe("dark");
    expect(transport.callsTo("set_setting")).toHaveLength(0);
  });

  it("mergeSettings writes only through the bound client without a persist call", async () => {
    const { client, transport } = await makeClient({});
    unbind = bindSettingsClient(client);

    mergeSettings({ theme: "nord", templateFolder: "T" });
    expect(client.get("theme")).toBe("nord");
    expect(client.get("templateFolder")).toBe("T");
    expect(useSettingsStore.getState().values.theme).toBe("nord");
    expect(useSettingsStore.getState().values.templateFolder).toBe("T");

    mergeSettings({ language: "fr" });
    expect(client.get("language")).toBe("fr");
    expect(useSettingsStore.getState().values.language).toBe("fr");
    expect(transport.callsTo("set_setting")).toHaveLength(0);
  });

  it("never-set key rollback (undefined) deletes the store key instead of projecting DEFAULTS", async () => {
    const { client, events } = await makeClient({ theme: "dark" });
    unbind = bindSettingsClient(client);
    // SettingsClient emits `undefined` when a set() on an unset key
    // rolls back (it deletes the key owner-side). The projection
    // deletes too rather than projecting DEFAULTS: that projection
    // left the store holding a value the owner did not have.
    expect(useSettingsStore.getState().values.accentColor).toBe("");
    events.emit("settings:changed", { key: "accentColor", value: undefined });
    expect(useSettingsStore.getState().values.accentColor).toBeUndefined();
    expect("accentColor" in useSettingsStore.getState().values).toBe(false);
    // pasteMediaFetch normalizes values, but an undefined rollback still
    // deletes rather than projecting the normalized default.
    events.emit("settings:changed", {
      key: "pasteMediaFetch",
      value: undefined,
    });
    expect("pasteMediaFetch" in useSettingsStore.getState().values).toBe(
      false,
    );
  });
});
