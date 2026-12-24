import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import { useCallback, useEffect, useState } from "react";
import type { SnippetItem } from "../types";
import { applyThemeBundle } from "../lib/theme-bundle";

export function useSnippets() {
  const queries =
    useViewServices()?.endpoints?.queries ?? getViewEndpoints().queries;
  const [snippets, setSnippets] = useState<SnippetItem[]>([]);
  const [loading, setLoading] = useState(false);

  const loadSnippets = useCallback(async () => {
    try {
      setLoading(true);
      const list = await queries.list_snippets().then(expectSuccess);
      setSnippets(
        list.map((snippet) => ({ ...snippet, mtime: Number(snippet.mtime) })),
      );
    } catch (e) {
      console.warn("Failed to list snippets:", e);
    } finally {
      setLoading(false);
    }
  }, [queries]);

  useEffect(() => {
    void loadSnippets();
  }, [loadSnippets]);

  const toggleSnippet = useCallback(
    async (snippetId: string, enabled: boolean) => {
      setSnippets((prev) =>
        prev.map((s) => (s.id === snippetId ? { ...s, enabled } : s)),
      );
      try {
        const bundle = await queries
          .set_snippet_enabled({
            id: snippetId,
            enabled,
          })
          .then(expectSuccess);
        applyThemeBundle(bundle.compiledCss);
      } catch (e) {
        console.error("Failed to toggle snippet:", e);
        void loadSnippets();
      }
    },
    [loadSnippets, queries],
  );

  return {
    snippets,
    loading,
    refresh: loadSnippets,
    toggleSnippet,
  };
}
