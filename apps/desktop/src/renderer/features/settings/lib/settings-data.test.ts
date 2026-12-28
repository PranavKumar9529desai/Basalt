import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizePasteMediaFetch } from "@workspace/app-api";
import {
  SETTINGS_DEFAULTS as GENERATED_DEFAULTS,
  SETTINGS_SCHEMA,
  type SettingsKey,
} from "../../../../../../../packages/platform/src/generated/settings-schema.generated";
import { APPEARANCE_SPECS } from "./specs/appearance";
import { CORE_SPECS } from "./specs";
import { FILES_LINKS_SPECS } from "./specs/filesLinks";
import {
  SETTINGS_DEFAULTS,
  createSettingsDataStore,
  settingScope,
  type SettingsDataStore,
} from "./settings-data";

let store: SettingsDataStore;

beforeEach(() => {
  store = createSettingsDataStore();
});

afterEach(() => {
  store.dispose();
});

describe("appearance font settings", () => {
  it("keeps saved interface fonts and defaults the added font roles", () => {
    store.merge({ fontFamily: "Legacy Interface Family" });

    const values = store.getSnapshot();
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
describe("settings scope (ADR-0152 generated schema)", () => {
  it("returns each key's explicit generated scope and no wildcard fallback", () => {
    for (const key of Object.keys(SETTINGS_SCHEMA)) {
      expect(settingScope(key), key).toBe(
        SETTINGS_SCHEMA[key as SettingsKey].scope,
      );
    }
    expect(settingScope("misspelledKey")).toBeUndefined();
  });

  it("classifies app-lifecycle and appearance keys as app-scoped", () => {
    for (const key of [
      "theme",
      "themeTransitionShape",
      "themeContrast",
      "writingVoice",
      "accentColor",
      "fontFamily",
      "textFontFamily",
      "monospaceFontFamily",
      "fontSize",
      "editorFontSize",
      "zoomLevel",
      "language",
      "autoCheckUpdates",
      "earlyAccess",
      "gpuPreference",
    ]) {
      expect(settingScope(key), key).toBe("app");
    }
  });

  it("classifies vault-scoped keys Obsidian keeps in the vault", () => {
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
      "defaultViewMode",
      "fileSortOrder",
      "autoRevealActiveFile",
      "dailyNotesFolder",
      "dailyNoteDateFormat",
      "dailyNoteTemplate",
      "templateFolder",
      "weeklyNotesEnabled",
      "enabledPlugins",
      "mermaidVaultTrust",
      "spellcheck",
      "spellcheckLanguages",
      "pasteMediaFetch",
      "calendarWeekStart",
      "fileAssociations",
      "autoUpdateLinks",
      "tasksGlobalFilter",
      "tasksDoneDateAutoAdd",
      "tasksCancelledDateAutoAdd",
      "tasksCreatedDateAutoAdd",
      "tasksStatusSequence",
      "tasksNewTaskPosition",
      "tasksRemoveScheduledOnRecurrence",
    ]) {
      expect(settingScope(key), key).toBe("vault");
    }
  });

  it("merges global then vault, vault winning per key", () => {
    store.merge({ theme: "dracula", templateFolder: "T" });
    const values = store.getSnapshot();
    expect(values.theme).toBe("dracula");
    expect(values.templateFolder).toBe("T");
    expect(values.attachmentFolder).toBe("_attachments");
  });

  it("derives every default from the generated Rust schema", () => {
    for (const key of Object.keys(SETTINGS_SCHEMA)) {
      expect(SETTINGS_DEFAULTS[key], key).toEqual(
        GENERATED_DEFAULTS[key as SettingsKey],
      );
      expect(SETTINGS_DEFAULTS[key], key).toEqual(
        SETTINGS_SCHEMA[key as SettingsKey].default,
      );
    }
  });

  it("covers every schema key with exactly one UI spec and no orphans", () => {
    const specs = Object.values(CORE_SPECS).flat();
    const specKeys = specs.flatMap((spec) => (spec.key ? [spec.key] : []));
    for (const key of Object.keys(SETTINGS_SCHEMA)) {
      expect(
        specKeys.filter((candidate) => candidate === key),
        `UI spec coverage for ${key}`,
      ).toHaveLength(1);
    }
    const orphans = specKeys.filter((key) => !(key in SETTINGS_SCHEMA));
    expect(orphans).toEqual([]);
    for (const spec of specs) {
      if (!spec.key) continue;
      expect(spec.name.trim().length, spec.key).toBeGreaterThan(0);
      expect(
        typeof spec.description === "string" && spec.description.length > 0,
        `${spec.key} description`,
      ).toBe(true);
      if (spec.type === "dropdown" || spec.type === "color") {
        expect(spec.options?.length, `${spec.key} options`).toBeGreaterThan(0);
      }
    }
  });
});

describe("pasteMediaFetch setting (#294)", () => {
  it("defaults to 'all' and normalizes legacy booleans and string modes", () => {
    store.merge({});
    expect(store.getSnapshot().pasteMediaFetch).toBe("all");

    store.merge({ pasteMediaFetch: true });
    expect(store.getSnapshot().pasteMediaFetch).toBe("all");

    store.merge({ pasteMediaFetch: false });
    expect(store.getSnapshot().pasteMediaFetch).toBe("off");

    store.merge({ pasteMediaFetch: "ai-only" });
    expect(store.getSnapshot().pasteMediaFetch).toBe("ai-only");

    store.merge({ pasteMediaFetch: "off" });
    expect(store.getSnapshot().pasteMediaFetch).toBe("off");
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
  let unbind: (() => void) | undefined;

  afterEach(() => {
    unbind?.();
    unbind = undefined;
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
    unbind = store.bind(client);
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
    expect(store.getSnapshot().theme).toBe("light");
    expect(seen).toEqual([{ key: "theme", value: "light" }]);

    resolvePersist?.();
    await pending;
    expect(transport.callsTo("set_setting")).toHaveLength(1);
  });

  it("rolls back locally and in the projection when set_setting rejects", async () => {
    const { client, events, transport } = await makeClient({ theme: "dark" });
    unbind = store.bind(client);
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
    expect(store.getSnapshot().theme).toBe("dark");
    expect(seen).toEqual([
      { key: "theme", value: "solarized" },
      { key: "theme", value: "dark" },
    ]);
    expect(errorSpy).toHaveBeenCalled();
  });

  it("setSetting writes through the bound client once and projects the rollback", async () => {
    const { client, transport } = await makeClient({ theme: "dark" });
    unbind = store.bind(client);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    transport.setResult("set_setting", () => {
      throw new Error("persist failed");
    });

    store.set("theme", "light");
    expect(store.getSnapshot().theme).toBe("light");

    await vi.waitFor(() => {
      expect(store.getSnapshot().theme).toBe("dark");
    });
    expect(client.get("theme")).toBe("dark");
    expect(transport.callsTo("set_setting").map((call) => call.args)).toEqual([
      { key: "theme", value: "light" },
    ]);
  });

  it("bind seeds merged defaults under client values and stops projecting after dispose", async () => {
    const { client } = await makeClient({ theme: "dracula", fontSize: 20 });
    unbind = store.bind(client);

    const values = store.getSnapshot();
    expect(values.theme).toBe("dracula");
    expect(values.fontSize).toBe(20);
    expect(values.zoomLevel).toBe(100);
    expect(client.get("zoomLevel")).toBe(100);

    await client.set("accentColor", "#336699");
    expect(store.getSnapshot().accentColor).toBe("#336699");

    unbind?.();
    unbind = undefined;
    await client.set("accentColor", "#000000");
    expect(store.getSnapshot().accentColor).toBe("#336699");
  });

  it("bind ignores pre-bind mirror values; the client is the sole source", async () => {
    const { client } = await makeClient({ theme: "dracula" });

    unbind = store.bind(client);

    expect(client.get("theme")).toBe("dracula");
    expect(store.getSnapshot().theme).toBe("dracula");
    // A store-only pre-bind value stays out of the owner.
    expect(client.get("accentColor")).toBe("");
    expect(store.getSnapshot().accentColor).toBe("");
  });

  it("applyAll emits only changed keys, projects them, and skips persist", async () => {
    const { client, events, transport } = await makeClient({
      theme: "dark",
      fontSize: 20,
    });
    unbind = store.bind(client);
    const seen: unknown[] = [];
    events.on("settings:changed", (payload) => seen.push(payload));

    client.applyAll({ theme: "dark", language: "fr" });

    expect(seen).toEqual([{ key: "language", value: "fr" }]);
    expect(client.get("language")).toBe("fr");
    expect(store.getSnapshot().language).toBe("fr");
    expect(store.getSnapshot().theme).toBe("dark");
    expect(transport.callsTo("set_setting")).toHaveLength(0);
  });

  it("mergeSettings writes only through the bound client without a persist call", async () => {
    const { client, transport } = await makeClient({});
    unbind = store.bind(client);

    store.merge({ theme: "nord", templateFolder: "T" });
    expect(client.get("theme")).toBe("nord");
    expect(client.get("templateFolder")).toBe("T");
    expect(store.getSnapshot().theme).toBe("nord");
    expect(store.getSnapshot().templateFolder).toBe("T");

    store.merge({ language: "fr" });
    expect(client.get("language")).toBe("fr");
    expect(store.getSnapshot().language).toBe("fr");
    expect(transport.callsTo("set_setting")).toHaveLength(0);
  });

  it("never-set key rollback (undefined) deletes the store key instead of projecting DEFAULTS", async () => {
    const { client, events } = await makeClient({ theme: "dark" });
    unbind = store.bind(client);
    // SettingsClient emits `undefined` when a set() on an unset key
    // rolls back (it deletes the key owner-side). The projection
    // deletes too rather than projecting DEFAULTS: that projection
    // left the store holding a value the owner did not have.
    expect(store.getSnapshot().accentColor).toBe("");
    events.emit("settings:changed", { key: "accentColor", value: undefined });
    expect(store.getSnapshot().accentColor).toBeUndefined();
    expect("accentColor" in store.getSnapshot()).toBe(false);
    // pasteMediaFetch normalizes values, but an undefined rollback still
    // deletes rather than projecting the normalized default.
    events.emit("settings:changed", {
      key: "pasteMediaFetch",
      value: undefined,
    });
    expect("pasteMediaFetch" in store.getSnapshot()).toBe(false);
  });

  it("unbound setSetting updates only the local projection without calling IPC", () => {
    store.set("theme", "nord");
    expect(store.getSnapshot().theme).toBe("nord");
  });
});
