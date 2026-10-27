import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useState } from "react";
import type { SnippetItem, ThemeBundleResponse } from "../types";
import { applyThemeBundle } from "../lib/theme-bundle";

export function useSnippets() {
  const [snippets, setSnippets] = useState<SnippetItem[]>([]);
  const [loading, setLoading] = useState(false);

  const loadSnippets = useCallback(async () => {
    try {
      setLoading(true);
      const list = await invoke<SnippetItem[]>("list_snippets");
      setSnippets(list);
    } catch (e) {
      console.warn("Failed to list snippets:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSnippets();
  }, [loadSnippets]);

  const toggleSnippet = useCallback(
    async (snippetId: string, enabled: boolean) => {
      setSnippets((prev) =>
        prev.map((s) => (s.id === snippetId ? { ...s, enabled } : s)),
      );
      try {
        const bundle = await invoke<ThemeBundleResponse>("set_snippet_enabled", {
          id: snippetId,
          enabled,
        });
        applyThemeBundle(bundle.compiledCss);
      } catch (e) {
        console.error("Failed to toggle snippet:", e);
        void loadSnippets();
      }
    },
    [loadSnippets],
  );

  return {
    snippets,
    loading,
    refresh: loadSnippets,
    toggleSnippet,
  };
}
