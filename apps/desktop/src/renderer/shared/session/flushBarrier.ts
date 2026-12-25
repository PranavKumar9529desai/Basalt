import type { AppRuntimeLike } from "../actions/appRuntimeRef";

export const DEFAULT_VAULT_SWITCH_TIMEOUT_MS = 5000;

export type VaultFlushBarrierResult =
  | { ok: true }
  | { ok: false; kind: "dirty"; dirtyPaths: string[]; message: string }
  | { ok: false; kind: "snapshot-failed"; message: string }
  | { ok: false; kind: "timeout"; message: string }
  | { ok: false; kind: "error"; message: string };

/**
 * Shared pre-switch and pre-quit flush barrier (ADR-0149):
 * 1. Drains `DocumentAuthority.flushAll()` (with one retry for in-flight saves).
 * 2. Flushes workspace persistence with `forceHarvest: true`.
 * 3. Bounds total wait by `timeoutMs`.
 *
 * Returns an actionable failure verdict without throwing so callers can keep
 * the active vault/window intact with unsaved edits preserved.
 */
export async function flushVaultWithBarrier(
  runtime: Pick<AppRuntimeLike, "app" | "flush"> | null,
  options: { timeoutMs?: number; action?: string } = {},
): Promise<VaultFlushBarrierResult> {
  if (!runtime) return { ok: true };
  const timeoutMs = options.timeoutMs ?? DEFAULT_VAULT_SWITCH_TIMEOUT_MS;
  const action = options.action ?? "switch vault";

  const work = (async (): Promise<VaultFlushBarrierResult> => {
    let stillDirty = await runtime.app.documentAuthority.flushAll();
    if (stillDirty.length > 0) {
      // One re-check drain lets an in-flight save that settled right as the
      // barrier started finish cleanly before aborting.
      stillDirty = await runtime.app.documentAuthority.flushAll();
    }
    if (stillDirty.length > 0) {
      return {
        ok: false,
        kind: "dirty",
        dirtyPaths: stillDirty,
        message: `Cannot ${action}: documents still dirty after flush: ${stillDirty.join(", ")}. Your edits are intact.`,
      };
    }
    const outcome = await runtime.flush({ forceHarvest: true });
    if (outcome === "failed") {
      return {
        ok: false,
        kind: "snapshot-failed",
        message: `Cannot ${action}: workspace snapshot was not persisted. Your edits are intact.`,
      };
    }
    return { ok: true };
  })();

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<VaultFlushBarrierResult>((resolve) => {
        timeoutHandle = setTimeout(() => {
          resolve({
            ok: false,
            kind: "timeout",
            message: `Cannot ${action}: saving timed out after ${timeoutMs}ms. Your edits are intact.`,
          });
        }, timeoutMs);
      }),
    ]);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      kind: "error",
      message: `Cannot ${action}: ${detail}. Your edits are intact.`,
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}
