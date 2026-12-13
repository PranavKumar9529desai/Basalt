import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { handleHostCommand, isHostCommand } from './hostAdapter';
import { coreHost } from '../coreHost';

export function setupRpcRouter(getMainWindow: () => BrowserWindow | null): void {
  ipcMain.handle(
    'basalt:rpc',
    async (_event: IpcMainInvokeEvent, { cmd, args }: { cmd: string; args?: unknown }) => {
      const window = getMainWindow();

      // Host-specific operations (dialogs, window chrome, shell opener)
      if (isHostCommand(cmd)) {
        return handleHostCommand(cmd, args, window);
      }

      // Domain operations run in the core process. The supervisor records the
      // vault a boot / switch attached to for respawn re-sync and the asset
      // protocol, so the router stays a pass-through.
      return coreHost.call(cmd, args ?? {});
    },
  );

  // Boot seed only. The inline bootstrap in index.html runs before the app
  // bundle (and therefore the core port handshake) exists.
  ipcMain.handle(
    'basalt:rpc_binary',
    async (_event: IpcMainInvokeEvent, { cmd, args }: { cmd: string; args?: unknown }) =>
      coreHost.callBinary(cmd, args ?? {}),
  );
}
