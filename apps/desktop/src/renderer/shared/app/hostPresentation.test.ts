// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerSettingsSections } from "../../features/settings";
import { createHostPresentation, type HostPresentation } from "./hostPresentation";

let presentation: HostPresentation | null = null;

afterEach(() => {
  presentation?.dispose();
  presentation = null;
});

describe("HostPresentation.resetForVaultSwitch", () => {
  it("closes app-lifetime modals and clears vault-scoped settings data", () => {
    presentation = createHostPresentation();
    presentation.commandPalette.getState().openPalette("editor:save");
    presentation.settingsModal.getState().open("appearance");
    presentation.themePreview.setState({
      isOpen: true,
      initialThemeId: null,
      candidateThemeId: null,
    });
    presentation.settingsData.replaceValues({
      theme: "nord",
      fileSortOrder: "mtime-desc",
      tabSize: "4",
    });

    presentation.resetForVaultSwitch();

    expect(presentation.commandPalette.getState().open).toBe(false);
    expect(presentation.settingsModal.getState().isOpen).toBe(false);
    expect(presentation.themePreview.getState().isOpen).toBe(false);
    const values = presentation.settingsData.getSnapshot();
    expect(values.theme).toBe("nord");
    expect(values.fileSortOrder).not.toBe("mtime-desc");
    expect(values.tabSize).not.toBe("4");
  });

  it("unbinds the old settings client so later changes cannot project", async () => {
    presentation = createHostPresentation();
    const listeners: Array<(payload: { key: string; value: unknown }) => void> =
      [];
    const client = {
      getAll: () => ({ theme: "dark", fileSortOrder: "mtime-desc" }),
      set: async () => {},
      applyAll: () => {},
      onChanged: (next: (payload: { key: string; value: unknown }) => void) => {
        listeners.push(next);
        return () => {
          const index = listeners.indexOf(next);
          if (index >= 0) listeners.splice(index, 1);
        };
      },
    };
    presentation.bindSettingsClient(client);
    expect(presentation.settingsData.getSnapshot().fileSortOrder).toBe(
      "mtime-desc",
    );
    const staleListener = listeners[0]!;

    presentation.resetForVaultSwitch();
    expect(listeners).toHaveLength(0);
    staleListener({ key: "theme", value: "old-vault" });
    expect(presentation.settingsData.getSnapshot().theme).toBe("dark");
  });
});

describe("built-in settings registrations", () => {
  it("registers sections idempotently without overwrite warnings", () => {
    presentation = createHostPresentation();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      registerSettingsSections(presentation);
      const count = presentation.settingsRegistry.getAll().length;
      expect(count).toBeGreaterThan(0);
      registerSettingsSections(presentation);
      expect(presentation.settingsRegistry.getAll()).toHaveLength(count);
      expect(
        warn.mock.calls.some((call) =>
          String(call[0]).includes("already registered"),
        ),
      ).toBe(false);
    } finally {
      warn.mockRestore();
    }
  });
});
