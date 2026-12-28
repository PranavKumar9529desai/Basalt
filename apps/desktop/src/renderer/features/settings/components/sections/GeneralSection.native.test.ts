// @vitest-environment jsdom
import type { HostUpdateController } from "@workspace/app-api";
import type { AppUpdateSnapshot } from "@workspace/platform";
import { signal } from "@workspace/utils/pure";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSettingsDataStore } from "../../lib/settings-data";
import { mountGeneralSection } from "./GeneralSection.native";

function makeSnapshot(
  overrides: Partial<AppUpdateSnapshot> = {},
): AppUpdateSnapshot {
  return {
    status: "idle",
    currentVersion: "0.11.0",
    availableVersion: null,
    releaseDate: null,
    releaseNotes: null,
    releaseUrl: null,
    progress: null,
    error: null,
    autoCheckUpdates: true,
    canAutoInstall: true,
    supported: true,
    ...overrides,
  };
}

const cleanups: Array<() => void> = [];

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!();
});

describe("General settings section", () => {
  it("composes the Updates group with the declarative general settings", async () => {
    const state = signal<AppUpdateSnapshot>(makeSnapshot());
    const checks: number[] = [];
    const controller: HostUpdateController = {
      state,
      getState: () => state.peek(),
      async checkNow() {
        checks.push(1);
        return state.peek();
      },
      async download() {
        return state.peek();
      },
      async installOrOpenRelease() {
        return state.peek();
      },
      async setAutoCheckUpdates(enabled: boolean) {
        state.set({ ...state.peek(), autoCheckUpdates: enabled });
      },
    };
    const settingsData = createSettingsDataStore();
    const query = signal("");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountGeneralSection(container, {
      updates: controller,
      settingsData,
      query,
    });
    cleanups.push(() => {
      handle.destroy();
      settingsData.dispose();
      container.remove();
      document.body.innerHTML = "";
    });

    expect(container.textContent).toContain("Updates");
    expect(
      container.querySelector("[data-basalt-update-current-version]")
        ?.textContent,
    ).toBe("v0.11.0");
    expect(container.textContent).toContain("Check for updates automatically");
    expect(container.textContent).not.toContain("Automatic updates");
    expect(container.textContent).toContain("Graphics acceleration");
    expect(
      container.querySelector('[data-setting-key="autoUpdates"]'),
    ).toBeNull();
    expect(
      container.querySelectorAll('[data-setting-key="autoCheckUpdates"]'),
    ).toHaveLength(1);

    container.querySelector<HTMLButtonElement>("[data-basalt-update-check]")!.click();
    await Promise.resolve();
    expect(checks).toHaveLength(1);

    query.set("gpu");
    const updatesGroup = container.querySelector<HTMLElement>(
      "[data-settings-updates-group]",
    )!;
    expect(updatesGroup.hidden).toBe(true);

    query.set("update");
    expect(updatesGroup.hidden).toBe(false);
  });
});
