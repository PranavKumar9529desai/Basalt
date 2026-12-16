import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from "electron";
import { handleHostCommand, isHostCommand } from "./hostAdapter";

/**
 * Renderer RPC router: host commands only (#508). Rust domain commands no
 * longer pass through main — the renderer talks to the core directly over
 * the transferred core port. Main-internal core calls (vault switch,
 * trash planning) use the supervisor channel in `coreHost`, not this hop.
 */
export function setupRpcRouter(
  getMainWindow: () => BrowserWindow | null,
): void {
  ipcMain.handle(
    "basalt:rpc",
    async (
      _event: IpcMainInvokeEvent,
      { cmd, args }: { cmd: string; args?: unknown },
    ) => {
      if (!isHostCommand(cmd)) {
        throw new Error(
          `unknown host command: ${cmd} (domain commands use the core port)`,
        );
      }
      return handleHostCommand(cmd, args, getMainWindow());
    },
  );
}
