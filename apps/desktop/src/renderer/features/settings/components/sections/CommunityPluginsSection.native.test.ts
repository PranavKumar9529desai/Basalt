// @vitest-environment jsdom
import { signal } from "@workspace/utils/pure";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { PluginInfo } from "../../../plugins/types";
import type { CommunityPluginRoster } from "../../lib/communityPluginContext";
import { mountCommunityPluginsSection } from "./CommunityPluginsSection.native";

beforeAll(() => {
  if (typeof Element.prototype.getAnimations !== "function") {
    Element.prototype.getAnimations = () => [];
  }
});

afterEach(() => {
  document.body.innerHTML = "";
});

function makePlugin(
  overrides: Partial<PluginInfo> & Pick<PluginInfo, "id" | "name">,
): PluginInfo {
  return {
    version: "1.0.0",
    capabilities: [],
    status: { kind: "loaded" },
    dir: `/plugins/${overrides.id}/`,
    commands: [],
    views: [],
    leaves: [],
    ...overrides,
  };
}

function findPluginRow(
  container: HTMLElement,
  pluginName: string,
): HTMLElement {
  const row = Array.from(container.querySelectorAll("div")).find(
    (candidate) =>
      candidate.querySelector('span[class*="sat-type-body"]')?.textContent ===
      pluginName,
  );
  if (!row) throw new Error(`Missing community plugin row: ${pluginName}`);
  return row as HTMLElement;
}

function rowSwitch(row: HTMLElement): HTMLButtonElement {
  const toggle = row.querySelector<HTMLButtonElement>('button[role="switch"]');
  if (!toggle) throw new Error("Missing community plugin toggle");
  return toggle;
}

function createRosterHarness(initial: {
  plugins?: PluginInfo[];
  isLoading?: boolean;
  error?: string | null;
}) {
  const rosterSig = signal<CommunityPluginRoster | null>(null);
  const calls = {
    load: 0,
    toggles: [] as Array<[string, boolean]>,
  };
  const setRoster = (next: {
    plugins?: PluginInfo[];
    isLoading?: boolean;
    error?: string | null;
  }) => {
    const prev = rosterSig.peek();
    rosterSig.set({
      plugins: next.plugins ?? prev?.plugins ?? [],
      isLoading: next.isLoading ?? prev?.isLoading ?? false,
      error: next.error ?? prev?.error ?? null,
      loadPlugins: () => {
        calls.load += 1;
        return Promise.resolve();
      },
      togglePlugin: (id, enabled) => {
        calls.toggles.push([id, enabled]);
        return Promise.resolve();
      },
    });
  };
  setRoster(initial);
  return { rosterSig, setRoster, calls };
}

describe("native Community plugins settings section", () => {
  it("loads once, shows loading/empty/list/error states, and reports counts and badges", () => {
    const harness = createRosterHarness({ plugins: [], isLoading: true });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountCommunityPluginsSection(container, {
      roster: harness.rosterSig,
    });
    try {
      expect(harness.calls.load).toBe(1);
      expect(container.textContent).toContain("Loading community plugins…");

      const loadingEl = Array.from(container.querySelectorAll("p")).find((p) =>
        p.textContent?.includes("Loading community plugins…"),
      )!;
      expect(loadingEl.hidden).toBe(false);

      const emptyTextEl = Array.from(container.querySelectorAll("p")).find(
        (p) => p.textContent?.includes("No community plugins installed"),
      )!;
      expect(emptyTextEl.parentElement!.hidden).toBe(true);

      // Loading with no plugins shows only the loading message.
      const reloadEmpty = Array.from(
        container.querySelectorAll<HTMLButtonElement>("button"),
      ).find((button) => button.textContent?.includes("Reload plugins"))!;
      expect(reloadEmpty.disabled).toBe(true);

      // Roster arrives with loaded, failed, and disabled plugins.
      const loaded = makePlugin({
        id: "note-links",
        name: "Note Links",
        version: "2.3.4",
        capabilities: ["vault:read", "editor:write"],
        status: { kind: "loaded" },
      });
      const failed = makePlugin({
        id: "broken",
        name: "Broken Plugin",
        version: "0.1.0",
        status: { kind: "failed", reason: "init exploded" },
      });
      const disabled = makePlugin({
        id: "paused",
        name: "Paused Plugin",
        version: "1.2.0",
        capabilities: ["vault:read"],
        status: { kind: "disabled" },
      });
      harness.setRoster({
        plugins: [loaded, failed, disabled],
        isLoading: false,
        error: "one plugin failed",
      });

      expect(loadingEl.hidden).toBe(true);
      expect(emptyTextEl.parentElement!.hidden).toBe(true);
      expect(container.textContent).toContain("3 plugins installed");
      expect(container.textContent).toContain("one plugin failed");

      const loadedRow = findPluginRow(container, "Note Links");
      expect(loadedRow.textContent).toContain("v2.3.4");
      expect(loadedRow.textContent).toContain("Loaded");
      expect(loadedRow.textContent).toContain("vault:read");
      expect(loadedRow.textContent).toContain("editor:write");
      expect(rowSwitch(loadedRow).getAttribute("aria-checked")).toBe("true");
      expect(rowSwitch(loadedRow).getAttribute("aria-labelledby")).toBe(
        loadedRow.querySelector('span[class*="sat-type-body"]')!.id,
      );

      const failedRow = findPluginRow(container, "Broken Plugin");
      expect(failedRow.textContent).toContain("Failed");
      expect(failedRow.textContent).toContain("init exploded");
      expect(rowSwitch(failedRow).getAttribute("aria-checked")).toBe("false");

      const disabledRow = findPluginRow(container, "Paused Plugin");
      expect(disabledRow.textContent).toContain("Disabled");
      expect(rowSwitch(disabledRow).getAttribute("aria-checked")).toBe("false");

      // Reload is enabled when not loading and calls the host roster.
      const reloadButton = Array.from(
        container.querySelectorAll<HTMLButtonElement>("button"),
      ).find((button) => button.textContent?.trim() === "Reload")!;
      expect(reloadButton.disabled).toBe(false);
      reloadButton.click();
      expect(harness.calls.load).toBe(2);

      // Switching toggles calls the roster with the next enabled state.
      rowSwitch(loadedRow).click();
      rowSwitch(disabledRow).click();
      expect(harness.calls.toggles).toEqual([
        ["note-links", false],
        ["paused", true],
      ]);

      // One plugin uses singular wording.
      harness.setRoster({ plugins: [loaded] });
      expect(container.textContent).toContain("1 plugin installed");
      expect(container.textContent).not.toContain("Broken Plugin");

      // Emptying the roster returns to the empty state.
      harness.setRoster({ plugins: [] });
      expect(container.querySelectorAll('[role="switch"]')).toHaveLength(0);
      expect(emptyTextEl.parentElement!.hidden).toBe(false);
    } finally {
      handle.destroy();
    }
    expect(container.children).toHaveLength(0);
  });

  it("shows an empty state when no roster is available and updates on destroy", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountCommunityPluginsSection(container);
    const emptyTextEl = Array.from(container.querySelectorAll("p")).find((p) =>
      p.textContent?.includes("No community plugins installed"),
    )!;
    expect(emptyTextEl.parentElement!.hidden).toBe(false);
    expect(container.querySelectorAll('[role="switch"]')).toHaveLength(0);
    handle.destroy();
    expect(container.children).toHaveLength(0);
  });
});
