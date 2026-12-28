// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { themes } from "@workspace/theme/manifest";
import { clearAppRuntime, setAppRuntime } from "../../actions/appRuntimeRef";
import {
  createHostPresentation,
  type HostPresentation,
} from "../../app/hostPresentation";
import { settingsSet, themeSet } from "./themeSettings";

let host: HostPresentation;

beforeEach(() => {
  host = createHostPresentation();
  setAppRuntime({
    app: {} as never,
    hostPresentation: host,
    workspace: {} as never,
    vaultPath: "/vault",
    flush: async () => "clean",
    dispose: () => {},
  } as never);
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-theme-mode");
  document.documentElement.classList.remove("theme-dark", "theme-light");
});

afterEach(() => {
  clearAppRuntime();
  host.dispose();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-theme-mode");
});

describe("theme_set", () => {
  it("sets a manifest theme, applies DOM attributes and awaits them", async () => {
    const result = (await themeSet({ id: "paper" })) as {
      id: string;
      mode: string;
      theme: string | null;
      themeMode: string | null;
      applied: boolean;
      settingsTheme: unknown;
      label: string;
    };
    expect(result).toMatchObject({
      id: "paper",
      mode: "light",
      theme: "paper",
      themeMode: "light",
      applied: true,
      settingsTheme: "paper",
    });
    expect(result.label).toBe("Paper");
    expect(document.documentElement.getAttribute("data-theme")).toBe("paper");
    expect(document.documentElement.dataset.themeMode).toBe("light");
    expect(host.settingsData.getRaw("theme")).toBe("paper");
  });

  it("rejects unknown theme ids and lists valid ids", async () => {
    await expect(themeSet({ id: "neon" })).rejects.toThrow(
      /unknown theme "neon".*dark/,
    );
    expect(themes.map((theme) => theme.id)).toContain("paper");
    expect(themes.length).toBeGreaterThan(0);
  });

  it("trims the id and reports the stored theme", async () => {
    const result = (await themeSet({ id: "  slate  " })) as {
      id: string;
      themeMode: string | null;
    };
    expect(result.id).toBe("slate");
    expect(result.themeMode).toBe("dark");
  });
});

describe("settings_set", () => {
  it("writes a boolean vault setting and reports previous + applied", async () => {
    const result = (await settingsSet({
      key: "mermaidVaultTrust",
      value: true,
    })) as {
      key: string;
      value: unknown;
      previous: unknown;
      applied: boolean;
    };
    expect(result).toMatchObject({
      key: "mermaidVaultTrust",
      value: true,
      previous: false,
      applied: true,
    });
    expect(host.settingsData.getRaw("mermaidVaultTrust")).toBe(true);
  });

  it("writes array and string keys through the host store", async () => {
    const arrayResult = (await settingsSet({
      key: "attachmentExcludePaths",
      value: ["archive/"],
    })) as { value: unknown; applied: boolean };
    expect(arrayResult.value).toEqual(["archive/"]);
    expect(arrayResult.applied).toBe(true);

    const stringResult = (await settingsSet({
      key: "attachmentFolder",
      value: "_files",
    })) as { value: unknown; applied: boolean };
    expect(stringResult.value).toBe("_files");
    expect(stringResult.applied).toBe(true);
  });

  it("routes theme writes through theme_set", async () => {
    const result = (await settingsSet({
      key: "theme",
      value: "light",
    })) as {
      key: string;
      value: unknown;
      applied: boolean;
      theme: { id: string; theme: string | null };
    };
    expect(result).toMatchObject({
      key: "theme",
      value: "light",
      applied: true,
    });
    expect(result.theme.id).toBe("light");
    expect(result.theme.theme).toBe("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("rejects missing keys, bad types and unknown themes", async () => {
    await expect(settingsSet({ key: "missingKey", value: 1 })).rejects.toThrow(
      /unknown settings key "missingKey"/,
    );
    await expect(
      settingsSet({ key: "mermaidVaultTrust", value: "yes" }),
    ).rejects.toThrow(/expects boolean/);
    await expect(
      settingsSet({ key: "attachmentExcludePaths", value: "archive" }),
    ).rejects.toThrow(/expects an array/);
    await expect(
      settingsSet({ key: "theme", value: "neon" }),
    ).rejects.toThrow(/unknown theme "neon"/);
    await expect(settingsSet({ key: "", value: true })).rejects.toThrow(
      /non-empty `key`/,
    );
  });
});
