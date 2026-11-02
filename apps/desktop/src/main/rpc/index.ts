import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { handleHostCommand, isHostCommand } from './hostAdapter';
import { coreHost } from '../coreHost';

const VAULT_BEARING_COMMANDS: Record<string, true> = {
  boot: true,
  set_vault: true,
  open_vault: true,
};

export function setupRpcRouter(getMainWindow: () => BrowserWindow | null): void {
  ipcMain.handle(
    'basalt:rpc',
    async (_event: IpcMainInvokeEvent, { cmd, args }: { cmd: string; args?: unknown }) => {
      const window = getMainWindow();

      // Host-specific operations (dialogs, window chrome, shell opener)
      if (isHostCommand(cmd)) {
        return handleHostCommand(cmd, args, window);
      }

      // Domain operations run in the core process.
      const result = await coreHost.call(cmd, args ?? {});
      if (VAULT_BEARING_COMMANDS[cmd]) {
        const vaultPath = (result as { vault_path?: unknown } | null)?.vault_path;
        if (typeof vaultPath === 'string') coreHost.activeVaultPath = vaultPath;
      }
      return result;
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
