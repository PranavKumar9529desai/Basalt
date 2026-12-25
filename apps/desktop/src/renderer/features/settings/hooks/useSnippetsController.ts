/**
 * Pure signal-driven controller for vault CSS snippets (ADR-0151).
 * Owns list loading, optimistic toggle, rollback on failure, and clean disposal
 * without React state.
 */
import { expectSuccess, type TransportOutcome } from "@workspace/platform";
import {
  DisposableStore,
  signal,
  type ReadonlySignal,
} from "@workspace/utils/pure";
import type { SnippetItem } from "../types";
import { applyThemeBundle } from "../lib/theme-bundle";

export interface SnippetQueriesPort {
  list_snippets(): Promise<
    TransportOutcome<readonly { id: string; name: string; enabled: boolean; mtime: number | bigint }[]>
  >;
  set_snippet_enabled(args: { id: string; enabled: boolean }): Promise<
    TransportOutcome<{ compiledCss: string }>
  >;
}

export interface SnippetsController {
  readonly snippets: ReadonlySignal<readonly SnippetItem[]>;
  readonly loading: ReadonlySignal<boolean>;
  readonly disposables: DisposableStore;
  refresh(): Promise<void>;
  toggleSnippet(snippetId: string, enabled: boolean): Promise<void>;
  dispose(): void;
}

export interface CreateSnippetsControllerOptions {
  queries: SnippetQueriesPort;
  applyCss?: (css: string) => void;
  autoLoad?: boolean;
}

export function createSnippetsController(
  options: CreateSnippetsControllerOptions,
): SnippetsController {
  const { queries, applyCss = applyThemeBundle, autoLoad = true } = options;
  const disposables = new DisposableStore();
  const snippets = signal<readonly SnippetItem[]>([]);
  const loading = signal(false);
  let disposed = false;

  disposables.add(() => {
    disposed = true;
  });

  const refresh = async (): Promise<void> => {
    if (disposed) return;
    try {
      loading.set(true);
      const list = await queries.list_snippets().then(expectSuccess);
      if (disposed) return;
      snippets.set(
        list.map((snippet) => ({ ...snippet, mtime: Number(snippet.mtime) })),
      );
    } catch (e) {
      if (!disposed) {
        console.warn("Failed to list snippets:", e);
      }
    } finally {
      if (!disposed) {
        loading.set(false);
      }
    }
  };

  const toggleSnippet = async (
    snippetId: string,
    enabled: boolean,
  ): Promise<void> => {
    if (disposed) return;
    snippets.update((prev) =>
      prev.map((s) => (s.id === snippetId ? { ...s, enabled } : s)),
    );
    try {
      const bundle = await queries
        .set_snippet_enabled({ id: snippetId, enabled })
        .then(expectSuccess);
      if (disposed) return;
      applyCss(bundle.compiledCss);
    } catch (e) {
      if (!disposed) {
        console.error("Failed to toggle snippet:", e);
        void refresh();
      }
    }
  };

  if (autoLoad) {
    void refresh();
  }

  return {
    snippets,
    loading,
    disposables,
    refresh,
    toggleSnippet,
    dispose: () => disposables.dispose(),
  };
}
