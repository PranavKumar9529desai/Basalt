import { createSpellcheck, type EndpointTables } from "@workspace/platform";
import { applyThemeBundle } from "../features/settings/runtime";
import type { BootResult } from "../features/vault";
import type { SettingsClient } from "../shared/app";
import { pruneRestoredLeavesFromTree, type AppRuntime } from "./appRuntime";

export function clearMermaidCacheIfLoaded(): void {
  if (typeof document === "undefined") return;
  if (!document.querySelector(".cm-editor")) return;
  void import("@workspace/editor").then((m) => m.clearMermaidCache());
}

/**
 * Apply boot/switch settings overlay, spellcheck languages, and compiled
 * theme bundle onto host-lifetime services.
 */
export function applyBootHostState(
  boot: BootResult,
  settings: SettingsClient,
  endpoints: EndpointTables,
): void {
  clearMermaidCacheIfLoaded();
  settings.replaceVaultOverlay(boot.settings, boot.vault_settings);
  const merged = settings.getAll();
  try {
    const spellcheck = createSpellcheck(endpoints);
    const platform = spellcheck.platform();
    if (platform === "win32" || platform === "linux") {
      const langs = Array.isArray(merged.spellcheckLanguages)
        ? merged.spellcheckLanguages.filter(
            (l): l is string => typeof l === "string",
          )
        : [];
      void spellcheck.setLanguages(langs);
    }
  } catch (error) {
    console.error("[BasaltHost] spellcheck init failed:", error);
  }
  applyThemeBundle(boot.theme_bundle);
}

/**
 * Pull the vault tree bytes concurrently with boot/switch and reconcile
 * restored leaves regardless of settle order.
 */
export function startHostTreeSeed(options: {
  boot: BootResult;
  endpoints: EndpointTables;
  earlyRawPromise?: Promise<ArrayBuffer | ArrayBufferView | null>;
  isStale: () => boolean;
  runtime: AppRuntime | null;
}): void {
  if (!options.boot.vault_path) return;
  void (async () => {
    try {
      let raw: ArrayBuffer | ArrayBufferView | null = options.earlyRawPromise
        ? await options.earlyRawPromise
        : null;
      if (!raw) {
        const outcome = await options.endpoints.bulk.get_vault_tree({});
        if (!outcome.ok) {
          throw new Error(
            `[boot] ${outcome.error.code}: ${outcome.error.message}`,
          );
        }
        raw = outcome.value;
      }
      if (options.isStale()) return;
      const runtime = options.runtime;
      if (!runtime) return;
      const tree = runtime.app.presentation.vaultTree;
      if (Array.isArray(raw)) {
        tree.store.getState().setTreeNodes(raw);
      } else {
        const decoded = tree.store.getState().applyTreeBytes(raw);
        if (!decoded.ok) {
          console.error("[BasaltHost] tree seed decode failed:", decoded.error);
          return;
        }
      }
      pruneRestoredLeavesFromTree(
        runtime.workspace,
        tree.store.getState().treeIndex,
      );
    } catch (err) {
      console.error("[BasaltHost] tree seed failed:", err);
    }
  })();
}
