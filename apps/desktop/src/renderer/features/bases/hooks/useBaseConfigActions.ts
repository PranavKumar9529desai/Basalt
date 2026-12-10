import { useCallback, useRef } from "react";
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
  // Serialize config patches: rapid successive edits (picker drag
  // crossings, blur-then-click pairs) dispatch one read-modify-write at a
  // time so a superseded dispatch cannot overwrite a newer change.
  const patchChainRef = useRef<Promise<void>>(Promise.resolve());
  const patch = useCallback(
    (change: ExtendedBaseConfigPatch) => {
      const run = async () => {
        const [, nextResult] = await patchBaseWithResult(path, view, change);
        if (nextResult && onQueryResult) {
          onQueryResult(nextResult);
          return;
        }
        await refresh();
      };
      const next = patchChainRef.current.then(run, run);
      patchChainRef.current = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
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
