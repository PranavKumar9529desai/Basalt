/**
 * `theme_set` and `settings_set`: write through the host presentation settings
 * store and confirm the DOM/theme and stored value landed.
 */
import {
  themeMode,
  themes,
  type ThemeId,
} from "@workspace/theme/manifest";
import { applyThemeAttributes } from "@workspace/ui/lib/theme";
import { SETTINGS_DEFAULTS } from "../../../features/settings/runtime";
import { getHostPresentation } from "../../app/hostPresentation";

const hasOwn = (target: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(target, key);

function validThemeIds(): string {
  return themes.map((theme) => theme.id).join(", ");
}

export interface ThemeSetResult {
  id: ThemeId;
  label: string;
  mode: string;
  theme: string | null;
  themeMode: string | null;
  settingsTheme: unknown;
  applied: boolean;
}

async function waitForFonts(timeoutMs = 400): Promise<void> {
  if (typeof document === "undefined") return;
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  if (!fonts?.ready) return;
  await Promise.race([
    fonts.ready.catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

async function waitForAttr(
  read: () => string | null,
  expected: string,
  timeoutMs = 500,
): Promise<boolean> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    if (read() === expected) return true;
    if (performance.now() >= deadline) return read() === expected;
    await new Promise<void>((resolve) => setTimeout(resolve, 8));
  }
}

export async function themeSet(args: { id: string }): Promise<ThemeSetResult> {
  const raw = typeof args.id === "string" ? args.id.trim() : "";
  if (!raw || !themes.some((theme) => theme.id === raw)) {
    throw new Error(
      `theme_set: unknown theme "${String(args.id)}"; valid: ${validThemeIds()}`,
    );
  }
  const id = raw as ThemeId;
  const meta = themes.find((theme) => theme.id === id)!;
  const host = getHostPresentation();
  host.settingsData.set("theme", id);
  if (typeof document !== "undefined") {
    applyThemeAttributes(document.documentElement, id);
  }
  await waitForFonts();
  const root = typeof document !== "undefined" ? document.documentElement : null;
  const attrApplied = root
    ? await waitForAttr(() => root.getAttribute("data-theme"), id)
    : true;
  const mode = root?.dataset.themeMode ?? themeMode(id);
  return {
    id,
    label: meta.label,
    mode: meta.mode,
    theme: root?.getAttribute("data-theme") ?? null,
    themeMode: mode,
    settingsTheme: host.settingsData.getRaw("theme"),
    applied: attrApplied && root?.getAttribute("data-theme") === id,
  };
}

function sameJson(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function validateSettingValue(key: string, defaultValue: unknown, value: unknown): void {
  if (value === undefined) {
    throw new Error(`settings_set: missing \`value\` for "${key}"`);
  }
  if (Array.isArray(defaultValue)) {
    if (!Array.isArray(value)) {
      throw new Error(`settings_set: "${key}" expects an array`);
    }
    return;
  }
  if (defaultValue !== null && typeof defaultValue === "object") {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`settings_set: "${key}" expects an object`);
    }
    return;
  }
  if (typeof value !== typeof defaultValue) {
    throw new Error(
      `settings_set: "${key}" expects ${typeof defaultValue}, got ${value === null ? "null" : typeof value}`,
    );
  }
  if (key === "theme" && (typeof value !== "string" || !themes.some((theme) => theme.id === value))) {
    throw new Error(
      `settings_set: unknown theme "${String(value)}"; valid: ${validThemeIds()}`,
    );
  }
}

export async function settingsSet(args: {
  key: string;
  value?: unknown;
}): Promise<Record<string, unknown>> {
  const key = typeof args.key === "string" ? args.key.trim() : "";
  if (!key) throw new Error("settings_set requires a non-empty `key`");
  if (!hasOwn(SETTINGS_DEFAULTS, key)) {
    throw new Error(
      `settings_set: unknown settings key "${key}"; use a key from the settings schema`,
    );
  }
  const defaultValue = (SETTINGS_DEFAULTS as Record<string, unknown>)[key];
  validateSettingValue(key, defaultValue, args.value);
  if (key === "theme") {
    const result = await themeSet({ id: String(args.value) });
    return {
      key,
      value: result.id,
      applied: result.applied,
      theme: result,
    };
  }
  const host = getHostPresentation();
  const previous = host.settingsData.getRaw(key);
  host.settingsData.set(key as never, args.value as never);
  const stored = host.settingsData.getRaw(key);
  return {
    key,
    value: stored,
    previous,
    applied: sameJson(stored, args.value),
  };
}
