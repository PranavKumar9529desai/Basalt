import { normalizePath } from "@workspace/ui";
import { appEventBridge } from "../events";

/**
 * Absolute filesystem path for a vault-relative path. The root comes from the
 * active session; normalizePath trims leading separators, so join the root
 * directly to keep a POSIX absolute path absolute (and a Windows drive intact).
 */
export function absoluteVaultPath(relativePath: string): string {
  const root = appEventBridge.sessionVaultPath;
  const normalizedRoot = root ? root.replace(/\\/g, "/").replace(/\/+$/, "") : "";
  return normalizedRoot
    ? `${normalizedRoot}/${normalizePath(relativePath)}`
    : normalizePath(relativePath);
}
