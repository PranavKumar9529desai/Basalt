/**
 * Serialized Bases config patch chain with CAS retry and new-item creation
 * (ADR-0151), hosted by the native Bases controller.
 */
import { isConflict } from "@workspace/utils";
import { openBasePath } from "./commands";
import { createItem, patchBaseWithResult } from "./patch";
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

export interface BaseConfigContext {
  path: string;
  view: string | undefined;
  search?: string | null;
  refresh: () => Promise<void>;
  onQueryResult?: (result: BaseResult) => void;
  cas?: BasePatchCas;
}

export interface BaseConfigActions {
  patch(change: ExtendedBaseConfigPatch): Promise<void>;
  newItem(): Promise<{ matched: boolean; partial: boolean }>;
}

export function createBaseConfigActions(
  getContext: () => BaseConfigContext,
): BaseConfigActions {
  // Serialize config patches: rapid successive edits (picker drag crossings,
  // blur-then-click pairs) dispatch one read-modify-write at a time so a
  // superseded dispatch cannot overwrite a newer change.
  let patchChain: Promise<void> = Promise.resolve();

  const patch = (change: ExtendedBaseConfigPatch): Promise<void> => {
    const run = async () => {
      const context = getContext();
      const cas = context.cas;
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
          context.path,
          context.view,
          change,
          undefined,
          context.search ?? null,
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
        // One retry on fresh bytes: the Rust patch is read-modify-write under
        // the same write lock, so the re-read revision is current.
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
      const matchesActiveView =
        !nextResult?.view || !context.view || nextResult.view === context.view;
      if (nextResult && context.onQueryResult && matchesActiveView) {
        context.onQueryResult(nextResult);
        return;
      }
      await context.refresh();
    };
    const next = patchChain.then(run, run);
    patchChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  const newItem = async (): Promise<{ matched: boolean; partial: boolean }> => {
    const context = getContext();
    const created = await createItem(context.path, context.view);
    await context.refresh();
    const opened = openBasePath(created.path);
    if (opened) await opened;
    return created;
  };

  return { patch, newItem };
}
