import { getViewEndpoints } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import { effect } from "@workspace/utils/pure";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SnippetItem } from "../types";
import {
  createSnippetsController,
  type SnippetQueriesPort,
  type SnippetsController,
} from "./useSnippetsController";

export function useSnippets() {
  const queries = (useViewServices()?.endpoints?.queries ??
    getViewEndpoints().queries) as unknown as SnippetQueriesPort;
  const controllerRef = useRef<SnippetsController | null>(null);
  const [snippets, setSnippets] = useState<SnippetItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const controller = createSnippetsController({ queries, autoLoad: true });
    controllerRef.current = controller;
    const stopSnippets = effect(() => {
      setSnippets([...controller.snippets.get()]);
    });
    const stopLoading = effect(() => {
      setLoading(controller.loading.get());
    });
    return () => {
      stopSnippets.dispose();
      stopLoading.dispose();
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [queries]);

  const refresh = useCallback(async () => {
    await controllerRef.current?.refresh();
  }, []);

  const toggleSnippet = useCallback(
    async (snippetId: string, enabled: boolean) => {
      await controllerRef.current?.toggleSnippet(snippetId, enabled);
    },
    [],
  );

  return {
    snippets,
    loading,
    refresh,
    toggleSnippet,
  };
}
