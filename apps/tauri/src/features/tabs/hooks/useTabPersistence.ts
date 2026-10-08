import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef } from "react";
import { useTabsStore } from "../store";

interface UseTabPersistenceOptions {
  debounceMs?: number;
  enabled?: boolean;
}

/**
 * Debounced save-back of the tabs workspace snapshot.
 *
 * Restore ran here as a post-commit effect until it moved to the route loader
 * (`restoreTabWorkspace`) — hydration now happens before React's first render,
 * so this hook only persists structural mutations.
 *
 * Subscribes to `persistVersion` instead of the full `tabs`/`pane` objects.
 * This avoids re-rendering the parent component on every `markTabDirty` call
 * (which fires on every keystroke). Structural mutations and active-tab
 * changes bump `persistVersion`; dirty state remains out of the workspace
 * persistence path because the editor document cache is separate.
 */
export function useTabPersistence({
  debounceMs = 400,
  enabled = true,
}: UseTabPersistenceOptions = {}) {
  const persistVersion = useTabsStore((state) => state.persistVersion);

  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      const snapshot = useTabsStore.getState().toWorkspaceSnapshot();
      invoke("set_workspace_key", {
        key: "tabsWorkspace",
        value: snapshot,
      }).catch((error) => {
        console.error("[tabs] failed to persist tabs workspace:", error);
      });
    }, debounceMs);

    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [debounceMs, enabled, persistVersion]);
}
