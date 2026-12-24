import { joinPath } from "@workspace/utils/pure";
import { getAppRuntime } from "./appRuntimeRef";

/** Absolute filesystem path for a vault-relative path in the active session. */
export function absoluteVaultPath(relativePath: string): string {
  return joinPath(getAppRuntime()?.vaultPath ?? "", relativePath);
}
