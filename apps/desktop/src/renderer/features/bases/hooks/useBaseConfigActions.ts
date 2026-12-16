import { useCallback, useRef } from "react";
import { isConflict } from "@workspace/utils";
import { openBasePath } from "../lib/commands";
import { createItem, patchBaseWithResult } from "../lib/patch";
import type { BaseResult, ExtendedBaseConfigPatch } from "../types";

/** CAS plumbing for patches: the revision to expect and where it flows back. */
export interface BasePatchCas {
  /** Current disk revision of the patched file; absent keeps the blind write. */
  expectedRev?: () => string | null | Promise<string | null>;
  /** A patch landed: adopt the written revision for the next chained patch. */
  onSavedRev?: (rev: string) => void;
  /** A patch failed: drop the cached revision so the next one re-reads it. */
  onPatchFailed?: () => void;
}

/** Toolbar mutations: every edit goes through the Rust config patcher. */
export function useBaseConfigActions(
  path: string,
  view: string | undefined,
  refresh: () => Promise<void>,
  onQueryResult?: (result: BaseResult) => void,
  cas?: BasePatchCas,
) {
  // Serialize config patches: rapid successive edits (picker drag
  // crossings, blur-then-click pairs) dispatch one read-modify-write at a
  // time so a superseded dispatch cannot overwrite a newer change.
  const patchChainRef = useRef<Promise<void>>(Promise.resolve());
  const patch = useCallback(
    (change: ExtendedBaseConfigPatch) => {
      const run = async () => {
        // A failed revision read fails the patch: it does not fall through
        // to the blind (expectation-omitted) write.
        const readExpected = async (): Promise<string | null> => {
          try {
            return (await cas?.expectedRev?.()) ?? null;
          } catch (error) {
            cas?.onPatchFailed?.();
            throw error;
          }
        };
        const write = (expected: string | null) =>
          patchBaseWithResult(
            path,
            view,
            change,
            undefined,
            undefined,
            expected,
          );

        let expected = await readExpected();
        let saved;
        let nextResult;
        try {
          [saved, nextResult] = await write(expected);
        } catch (error) {
          if (!cas || !isConflict(error)) {
            cas?.onPatchFailed?.();
            throw error;
          }
          // One retry on fresh bytes: the Rust patch is read-modify-write
          // under the same write lock, so the re-read revision is current.
          cas.onPatchFailed?.();
          expected = await readExpected();
          try {
            [saved, nextResult] = await write(expected);
          } catch (retryError) {
            cas.onPatchFailed?.();
            throw retryError;
          }
        }
        cas?.onSavedRev?.(saved.rev);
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
    [cas, path, view, refresh, onQueryResult],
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
