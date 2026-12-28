// @vitest-environment jsdom
import type { HostUpdateController } from "@workspace/app-api";
import type { AppUpdateSnapshot } from "@workspace/platform";
import { signal } from "@workspace/utils/pure";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  mountUpdatesSection,
  type UpdatesSectionHandle,
} from "./UpdatesSection.native";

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

interface UpdatesHarness {
  readonly container: HTMLDivElement;
  readonly handle: UpdatesSectionHandle;
  readonly calls: {
    checkNow: number;
    download: number;
    installOrOpenRelease: number;
    setAutoCheckUpdates: boolean[];
  };
  emit(overrides: Partial<AppUpdateSnapshot>): void;
  cleanup(): void;
}

const cleanups: Array<() => void> = [];

function mountUpdates(
  initial: Partial<AppUpdateSnapshot> = {},
): UpdatesHarness {
  const state = signal<AppUpdateSnapshot>(makeSnapshot(initial));
  const calls = {
    checkNow: 0,
    download: 0,
    installOrOpenRelease: 0,
    setAutoCheckUpdates: [] as boolean[],
  };
  const controller: HostUpdateController = {
    state,
    getState: () => state.peek(),
    async checkNow() {
      calls.checkNow += 1;
      return state.peek();
    },
    async download() {
      calls.download += 1;
      return state.peek();
    },
    async installOrOpenRelease() {
      calls.installOrOpenRelease += 1;
      return state.peek();
    },
    async setAutoCheckUpdates(enabled: boolean) {
      calls.setAutoCheckUpdates.push(enabled);
      state.set({ ...state.peek(), autoCheckUpdates: enabled });
    },
  };
  const container = document.createElement("div");
  document.body.appendChild(container);
  const handle = mountUpdatesSection(container, { controller });
  const cleanup = () => {
    handle.destroy();
    container.remove();
    document.body.innerHTML = "";
  };
  cleanups.push(cleanup);
  return {
    container,
    handle,
    calls,
    emit(overrides) {
      state.set({ ...state.peek(), ...overrides });
    },
    cleanup,
  };
}

function checkButton(container: HTMLElement): HTMLButtonElement {
  return container.querySelector<HTMLButtonElement>(
    "[data-basalt-update-check]",
  )!;
}

function primaryButton(container: HTMLElement): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>(
    "[data-basalt-update-primary]",
  );
}

function statusText(container: HTMLElement): string {
  return (
    container.querySelector<HTMLElement>("[data-basalt-update-status-text]")
      ?.textContent ?? ""
  );
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!();
});

describe("Settings Updates section", () => {
  it("shows the current version, autoCheckUpdates toggle, and manual check button", async () => {
    const harness = mountUpdates();
    const { container } = harness;

    expect(container.textContent).toContain("Updates");
    expect(container.textContent).toContain("Current version");
    const versionEl = container.querySelector<HTMLElement>(
      "[data-basalt-update-current-version]",
    );
    expect(versionEl?.textContent).toBe("v0.11.0");
    expect(versionEl?.className).toContain("tabular-nums");

    expect(container.textContent).toContain(
      "Check for updates automatically",
    );
    expect(container.textContent).toContain("Check for updates");
    expect(checkButton(container).textContent).toBe("Check for updates");

    const toggle = container.querySelector<HTMLButtonElement>(
      "[data-basalt-update-auto-check]",
    )!;
    expect(toggle).not.toBeNull();
    toggle.click();
    await Promise.resolve();
    expect(harness.calls.setAutoCheckUpdates).toEqual([false]);
    expect(toggle.getAttribute("aria-checked")).toBe("false");

    checkButton(container).click();
    await Promise.resolve();
    expect(harness.calls.checkNow).toBe(1);
  });

  it("shows Checking for updates… with a busy disabled button while checking", () => {
    const harness = mountUpdates();
    checkButton(harness.container).click();
    harness.emit({ status: "checking" });

    expect(statusText(harness.container)).toBe("Checking for updates…");
    const button = checkButton(harness.container);
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(
      harness.container.querySelector("[data-basalt-update-status]")?.getAttribute(
        "aria-busy",
      ),
    ).toBe("true");
  });

  it("reports Basalt is up to date after a manual check settles idle", () => {
    const harness = mountUpdates();
    expect(statusText(harness.container)).toBe("");

    checkButton(harness.container).click();
    harness.emit({ status: "checking" });
    harness.emit({ status: "idle" });

    expect(statusText(harness.container)).toBe("Basalt is up to date");
    expect(checkButton(harness.container).disabled).toBe(false);
  });

  it("does not claim up to date on unpackaged builds after a manual check", () => {
    const harness = mountUpdates({ supported: false });

    checkButton(harness.container).click();
    harness.emit({ status: "checking" });
    harness.emit({ status: "idle", supported: false });

    expect(statusText(harness.container)).toBe(
      "Updates are only available in packaged builds.",
    );
    expect(statusText(harness.container)).not.toContain("up to date");
  });

  it("renders an available update with Download update wired to download()", async () => {
    const harness = mountUpdates();
    harness.emit({
      status: "available",
      availableVersion: "0.12.0",
      canAutoInstall: true,
    });

    expect(statusText(harness.container)).toBe("Update v0.12.0 available");
    const primary = primaryButton(harness.container)!;
    expect(primary.hidden).toBe(false);
    expect(primary.textContent).toBe("Download update");
    primary.click();
    await Promise.resolve();
    expect(harness.calls.download).toBe(1);
    expect(harness.calls.installOrOpenRelease).toBe(0);
  });

  it("shows Download release on unsigned macOS and opens the release instead of downloading", async () => {
    const harness = mountUpdates();
    harness.emit({
      status: "available",
      availableVersion: "0.12.0",
      canAutoInstall: false,
    });

    expect(statusText(harness.container)).toBe("Update v0.12.0 available");
    const primary = primaryButton(harness.container)!;
    expect(primary.textContent).toBe("Download release");
    primary.click();
    await Promise.resolve();
    expect(harness.calls.installOrOpenRelease).toBe(1);
    expect(harness.calls.download).toBe(0);
  });

  it("renders a live progress bar and percentage while downloading", () => {
    const harness = mountUpdates();
    harness.emit({
      status: "downloading",
      availableVersion: "0.12.0",
      progress: 42.6,
    });

    expect(statusText(harness.container)).toBe("Downloading update…");
    expect(
      harness.container.querySelector('[role="progressbar"]'),
    ).not.toBeNull();
    expect(
      harness.container.querySelector<HTMLElement>(
        "[data-basalt-update-percent]",
      )?.textContent,
    ).toBe("43%");
    expect(
      harness.container.querySelector<HTMLElement>(
        "[data-basalt-update-progress-host]",
      )?.hidden,
    ).toBe(false);
    expect(primaryButton(harness.container)?.hidden).toBe(true);
  });

  it("renders downloaded state with Restart to update wired to installOrOpenRelease()", async () => {
    const harness = mountUpdates();
    harness.emit({
      status: "downloaded",
      availableVersion: "0.12.0",
      progress: 100,
    });

    expect(statusText(harness.container)).toBe(
      "Update v0.12.0 ready to install",
    );
    const primary = primaryButton(harness.container)!;
    expect(primary.hidden).toBe(false);
    expect(primary.textContent).toBe("Restart to update");
    primary.click();
    await Promise.resolve();
    expect(harness.calls.installOrOpenRelease).toBe(1);
  });

  it("surfaces manual errors inline and retries through Check for updates", async () => {
    const harness = mountUpdates();
    checkButton(harness.container).click();
    harness.emit({ status: "checking" });
    harness.emit({
      status: "error",
      error: "You appear to be offline. Check your connection and try again.",
    });

    const status = harness.container.querySelector<HTMLElement>(
      "[data-basalt-update-status]",
    )!;
    expect(status.hidden).toBe(false);
    expect(statusText(harness.container)).toBe(
      "You appear to be offline. Check your connection and try again.",
    );
    expect(
      harness.container.querySelector("[data-basalt-update-error]")?.getAttribute(
        "role",
      ),
    ).toBe("alert");
    const button = checkButton(harness.container);
    expect(button.disabled).toBe(false);
    button.click();
    await Promise.resolve();
    expect(harness.calls.checkNow).toBe(2);
  });

  it("uses a clear fallback message when the error text is empty", () => {
    const harness = mountUpdates();
    harness.emit({ status: "error", error: null });

    expect(statusText(harness.container)).toContain(
      "Could not check for updates",
    );
  });
});
