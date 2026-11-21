import { useCallback } from "react";
import { openBasePath } from "../lib/commands";
import { createItem, patchBase, type BasePatch } from "../lib/patch";

/** Toolbar mutations: every edit goes through the Rust config patcher. */
export function useBaseConfigActions(
  path: string,
  view: string | undefined,
  refresh: () => Promise<void>,
) {
  const patch = useCallback(
    async (change: BasePatch) => {
      await patchBase(path, view, change);
      await refresh();
    },
    [path, view, refresh],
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
