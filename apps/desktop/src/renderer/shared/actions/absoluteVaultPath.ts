import { joinPath } from "@workspace/utils";
import { appEventBridge } from "../events";

/** Absolute filesystem path for a vault-relative path in the active session. */
export function absoluteVaultPath(relativePath: string): string {
  return joinPath(appEventBridge.sessionVaultPath ?? "", relativePath);
}
