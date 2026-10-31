import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { handleHostCommand, isHostCommand } from './hostAdapter';
import { nativeBridge } from './nativeBridge';

export function setupRpcRouter(getMainWindow: () => BrowserWindow | null): void {
  // 1. Primary Unified JSON RPC Channel (matches ADR-091 §3.1)
  ipcMain.handle(
    'basalt:rpc',
    async (_event: IpcMainInvokeEvent, { cmd, args }: { cmd: string; args?: unknown }) => {
      const window = getMainWindow();

      // Host-specific operations (dialogs, window chrome, shell opener)
      if (isHostCommand(cmd)) {
        return handleHostCommand(cmd, args, window);
      }

      // Domain operations delegated directly to Rust Core via in-process C-ABI
      return nativeBridge.invoke(cmd, args);
    },
  );

  // 2. Dedicated Binary Buffer Channel (Graph WebGL snapshot, flat tree)
  ipcMain.handle(
    'basalt:rpc_binary',
    async (_event: IpcMainInvokeEvent, { cmd, args }: { cmd: string; args?: unknown }) => {
      const raw = await nativeBridge.invokeBinary(cmd, args);
      return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    },
  );
}
