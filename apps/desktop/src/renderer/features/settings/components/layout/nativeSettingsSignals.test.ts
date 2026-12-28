// @vitest-environment jsdom
import {
  signal,
  type ReadonlySignal,
  type Signal,
} from "@workspace/utils/pure";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createSettingsDataStore,
  type SettingsClientLike,
  type SettingsDataStore,
} from "../../lib/settings-data";
import type { SettingItemSpec } from "../../types";
import { mountSettingsFields } from "./nativeLayout";

beforeAll(() => {
  if (typeof Element.prototype.getAnimations !== "function") {
    Element.prototype.getAnimations = () => [];
  }
});

let unbindClient: (() => void) | undefined;
let settingsData: SettingsDataStore | undefined;

afterEach(() => {
  unbindClient?.();
  unbindClient = undefined;
  settingsData?.dispose();
  settingsData = undefined;
  document.body.innerHTML = "";
});

interface FakeClientHarness {
  client: SettingsClientLike;
  readonly values: Record<string, unknown>;
  readonly keySignals: Map<string, Signal<unknown>>;
  readonly writes: Array<[string, unknown]>;
  failNext: boolean;
  emitChanged(key: string, value: unknown): void;
  pushHostValue(key: string, value: unknown): void;
}

function createFakeSettingsClient(
  initial: Record<string, unknown>,
): FakeClientHarness {
  const values: Record<string, unknown> = { ...initial };
  const keySignals = new Map<string, Signal<unknown>>();
  const listeners = new Set<(payload: { key: string; value: unknown }) => void>();
  const writes: Array<[string, unknown]> = [];
  const harness: FakeClientHarness = {
    values,
    keySignals,
    writes,
    failNext: false,
    client: null as unknown as SettingsClientLike,
    emitChanged(key, value) {
      for (const listener of listeners) listener({ key, value });
    },
    pushHostValue(key, value) {
      values[key] = value;
      ensureSignal(key).set(value);
      for (const listener of listeners) listener({ key, value });
    },
  };

  const ensureSignal = (key: string): Signal<unknown> => {
    let sig = keySignals.get(key);
    if (!sig) {
      sig = signal(values[key]);
      keySignals.set(key, sig);
    }
    return sig;
  };

  const applyKey = (key: string, value: unknown) => {
    if (Object.is(values[key], value)) return;
    values[key] = value;
    ensureSignal(key).set(value);
    harness.emitChanged(key, value);
  };

  const client: SettingsClientLike = {
    getAll: () => ({ ...values }),
    applyAll(incoming) {
      for (const [key, value] of Object.entries(incoming)) {
        applyKey(key, value);
      }
    },
    signal<T = unknown>(key: string): ReadonlySignal<T> {
      return ensureSignal(key) as unknown as ReadonlySignal<T>;
    },
    onChanged(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async set(key: string, value: unknown) {
      const hadKey = key in values;
      const previous = values[key];
      writes.push([key, value]);
      applyKey(key, value);
      if (harness.failNext) {
        harness.failNext = false;
        await Promise.resolve();
        if (hadKey) applyKey(key, previous);
        else {
          delete values[key];
          ensureSignal(key).set(undefined);
          harness.emitChanged(key, undefined);
        }
        throw new Error("persist failed");
      }
    },
  };
  harness.client = client;
  return harness;
}

const TEXT_SPECS: SettingItemSpec[] = [
  {
    key: "templateFolder",
    name: "Template folder",
    description: "Where templates live",
    type: "text",
  },
];

describe("native settings host signal projection", () => {
  it("writes through the bound host client and exposes optimistic and rolled-back values", async () => {
    const harness = createFakeSettingsClient({ templateFolder: "Templates" });
    settingsData = createSettingsDataStore();
    unbindClient = settingsData.bind(harness.client);

    const container = document.createElement("div");
    document.body.appendChild(container);
    const fields = mountSettingsFields({
      specs: TEXT_SPECS,
      query: signal(""),
      settingsData,
    });
    container.appendChild(fields.element);
    const input = container.querySelector<HTMLInputElement>(
      '[data-setting-key="templateFolder"] input',
    )!;
    expect(input.value).toBe("Templates");

    // Host signal update (e.g. another window/backend) updates the native control.
    harness.pushHostValue("templateFolder", "Shared");
    expect(input.value).toBe("Shared");

    // A control write goes through the host client.
    harness.failNext = true;
    input.value = "Attempt";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("blur", { bubbles: true }));
    expect(harness.writes).toContainEqual(["templateFolder", "Attempt"]);

    // Rollback lands on the host signal and projects back to the control.
    await vi.waitFor(() => {
      expect(harness.values.templateFolder).toBe("Shared");
    });
    await vi.waitFor(() => {
      expect(input.value).toBe("Shared");
    });

    // Direct writeSetting helper also writes through the bound client.
    settingsData.write("templateFolder", "Notes");
    expect(harness.writes).toContainEqual(["templateFolder", "Notes"]);
    expect(harness.values.templateFolder).toBe("Notes");

    fields.destroy();
    expect(container.children).toHaveLength(0);
  });
});

describe("native settings controls visual state", () => {
  it("keeps switch root layout classes and paints color swatches including Default", () => {
    settingsData = createSettingsDataStore();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const fields = mountSettingsFields({
      specs: [
        {
          key: "autoCheckUpdates",
          name: "Automatic update checks",
          description: "Check for updates",
          type: "toggle",
        },
        {
          key: "accentColor",
          name: "Accent color",
          description: "Accent color for controls",
          type: "color",
          options: [
            { label: "Default", value: "" },
            { label: "Purple", value: "#7c3aed" },
          ],
        },
      ],
      query: signal(""),
      settingsData,
    });
    container.appendChild(fields.element);

    const toggle = container.querySelector<HTMLButtonElement>(
      'button[role="switch"]',
    )!;
    expect(toggle.className).toContain("relative inline-block h-5 w-9");
    expect(toggle.querySelector("span")?.className).toContain(
      "absolute top-1/2 left-0",
    );

    const swatches = container.querySelectorAll<HTMLButtonElement>(
      "[data-color-swatch]",
    );
    expect(swatches).toHaveLength(2);
    for (const swatch of swatches) {
      expect(
        swatch.style.backgroundColor,
        swatch.dataset.colorSwatch,
      ).not.toBe("");
      expect(swatch.getAttribute("style"), swatch.dataset.colorSwatch).toContain(
        "background-color",
      );
      expect(swatch.className, swatch.dataset.colorSwatch).toContain("ring-");
    }
    const defaultSwatch = swatches[0]!;
    expect(defaultSwatch.style.backgroundColor).toContain("var(--sat-surface-3)");

    fields.destroy();
    expect(toggle.isConnected).toBe(false);
    expect(container.children).toHaveLength(0);
  });
});
