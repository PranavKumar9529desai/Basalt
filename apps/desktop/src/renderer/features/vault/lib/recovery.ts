import type { RecoveryVersion } from "../types";

const RPC_WRAPPER = /^(?:Error invoking remote method '[^']*':\s*)?(?:Error:\s*)*/;

/** The host wraps IPC failures twice; the dialog shows the sentence, not the plumbing. */
export function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const stripped = raw.replace(RPC_WRAPPER, "").trim();
  return stripped.length > 0 ? stripped : raw;
}

/** The version directly behind `timestamp` in a newest-first timeline. */
export function olderVersion(
  versions: RecoveryVersion[],
  timestamp: string | null,
): RecoveryVersion | null {
  if (!timestamp) return null;
  const index = versions.findIndex((version) => version.timestamp === timestamp);
  return index >= 0 ? (versions[index + 1] ?? null) : null;
}
