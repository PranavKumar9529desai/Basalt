import { useCallback } from "react";
import { openBasePath } from "../lib/commands";
import { createItem, patchBaseWithResult } from "../lib/patch";
import type { BaseResult, ExtendedBaseConfigPatch } from "../types";

/** Toolbar mutations: every edit goes through the Rust config patcher. */
export function useBaseConfigActions(
  path: string,
  view: string | undefined,
  refresh: () => Promise<void>,
  onQueryResult?: (result: BaseResult) => void,
) {
  const patch = useCallback(
    async (change: ExtendedBaseConfigPatch) => {
      const [, nextResult] = await patchBaseWithResult(path, view, change);
      if (nextResult && onQueryResult) {
        onQueryResult(nextResult);
        return;
      }
      await refresh();
    },
    [path, view, refresh, onQueryResult],
  );

  const newItem = useCallback(async () => {
    const created = await createItem(path, view);
    await refresh();
    const opened = openBasePath(created.path);
    if (opened) await opened;
    return created;
  }, [path, view, refresh]);

  return { patch, newItem };
}
