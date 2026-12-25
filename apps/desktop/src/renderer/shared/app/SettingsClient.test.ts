import { describe, expect, it, vi } from "vitest";
import { EventBus } from "./EventBus";
import { SettingsClient } from "./SettingsClient";
import { createFakeTransport } from "./testing";

describe("SettingsClient", () => {
  it("layers defaults < app < vault and reverts stale vault keys on switch", () => {
    const transport = createFakeTransport();
    const events = new EventBus();
    const settings = new SettingsClient(
      transport,
      events,
      {},
      { theme: "dark", fontSize: 14, fileSortOrder: "name-asc" },
    );

    const fontSig = settings.signal<number>("fontSize");
    const sortSig = settings.signal<string>("fileSortOrder");
    const tabSig = settings.signal<string | undefined>("tabSize");
    const fontChanges: number[] = [];
    const sortChanges: string[] = [];
    const tabChanges: Array<string | undefined> = [];
    fontSig.subscribe(() => fontChanges.push(fontSig.get()));
    sortSig.subscribe(() => sortChanges.push(sortSig.get()));
    tabSig.subscribe(() => tabChanges.push(tabSig.get()));

    settings.replaceVaultOverlay(
      { theme: "nord", fontSize: 16 },
      { fileSortOrder: "name-desc", tabSize: "4" },
    );

    expect(settings.get("theme")).toBe("nord");
    expect(fontSig.get()).toBe(16);
    expect(sortSig.get()).toBe("name-desc");
    expect(tabSig.get()).toBe("4");

    settings.replaceVaultOverlay(undefined, { fileSortOrder: "mtime-desc" });

    expect(settings.get("theme")).toBe("nord");
    expect(fontSig.get()).toBe(16);
    expect(sortSig.get()).toBe("mtime-desc");
    expect(tabSig.get()).toBeUndefined();
    expect(settings.has("tabSize")).toBe(false);
    expect(fontChanges).toEqual([16]);
    expect(sortChanges).toEqual(["name-desc", "mtime-desc"]);
    expect(tabChanges).toEqual(["4", undefined]);
  });

  it("updates per-key signal and emits optimistically, then rolls back on rejection", async () => {
    const transport = createFakeTransport();
    const events = new EventBus();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const settings = new SettingsClient(transport, events, { theme: "dark" });
      const themeSig = settings.signal<string>("theme");
      const customSig = settings.signal<string | undefined>("custom");
      const seen: Array<{ key: string; value: unknown }> = [];
      events.on("settings:changed", (payload) => seen.push(payload));

      let rejectPersist: ((err: Error) => void) | undefined;
      transport.setResult(
        "set_setting",
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectPersist = reject;
          }),
      );

      const p1 = settings.set("theme", "light");
      expect(settings.get("theme")).toBe("light");
      expect(themeSig.get()).toBe("light");
      expect(seen).toEqual([{ key: "theme", value: "light" }]);

      rejectPersist?.(new Error("disk full"));
      await expect(p1).rejects.toThrow("disk full");

      expect(settings.get("theme")).toBe("dark");
      expect(themeSig.get()).toBe("dark");
      expect(seen).toEqual([
        { key: "theme", value: "light" },
        { key: "theme", value: "dark" },
      ]);

      transport.setResult("set_setting", () => {
        throw new Error("denied");
      });
      await expect(settings.set("custom", "val")).rejects.toThrow("denied");
      expect(settings.has("custom")).toBe(false);
      expect(customSig.get()).toBeUndefined();
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("does not clobber a newer write when an older persist rejects", async () => {
    const transport = createFakeTransport();
    const events = new EventBus();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const settings = new SettingsClient(transport, events, { theme: "dark" });
      const resolvers: Array<{
        resolve: () => void;
        reject: (e: Error) => void;
      }> = [];
      transport.setResult(
        "set_setting",
        () =>
          new Promise<void>((resolve, reject) => {
            resolvers.push({ resolve, reject });
          }),
      );

      const first = settings.set("theme", "light");
      const second = settings.set("theme", "solarized");

      resolvers[0]!.reject(new Error("stale failure"));
      await expect(first).rejects.toThrow("stale failure");
      expect(settings.get("theme")).toBe("solarized");

      resolvers[1]!.resolve();
      await second;
      expect(settings.get("theme")).toBe("solarized");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("applyAll updates changed keys, preserves non-vault keys across clearVaultOverlay, and skips IPC", () => {
    const transport = createFakeTransport();
    const events = new EventBus();
    const settings = new SettingsClient(
      transport,
      events,
      { theme: "dark" },
      { theme: "dark", language: "en" },
    );
    const langSig = settings.signal<string>("language");
    const seen: Array<{ key: string; value: unknown }> = [];
    events.on("settings:changed", (payload) => seen.push(payload));

    settings.replaceVaultOverlay(undefined, { tabSize: "4" });
    seen.length = 0;

    settings.applyAll({ theme: "dark", language: "fr" });
    expect(langSig.get()).toBe("fr");
    expect(seen).toEqual([{ key: "language", value: "fr" }]);
    expect(transport.callsTo("set_setting")).toHaveLength(0);

    settings.clearVaultOverlay();
    expect(settings.get("language")).toBe("fr");
    expect(settings.has("tabSize")).toBe(false);
  });
});
