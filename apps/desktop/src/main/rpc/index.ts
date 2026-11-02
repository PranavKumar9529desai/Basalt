import { BrowserWindow, ipcMain, MessageChannelMain, type IpcMainInvokeEvent, type MessagePortMain } from 'electron';
import {
  FrameKind,
  decodeCommandRequest,
  decodeFrame,
  encodeError,
  encodeFrame,
} from '@workspace/platform/wire';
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

  // 2. Boot seed only. The steady-state snapshot path is the core port below;
  //    the inline bootstrap in index.html calls this before the app bundle (and
  //    therefore the port handshake) exists. No slicing: the Buffer is already
  //    exactly the snapshot, and `ipcMain.handle` clones it once.
  ipcMain.handle(
    'basalt:rpc_binary',
    async (_event: IpcMainInvokeEvent, { cmd, args }: { cmd: string; args?: unknown }) => {
      const cached = nativeBridge.cachedBinary(cmd);
      if (cached) return cached;
      return nativeBridge.invokeBinary(cmd, args ?? {});
    },
  );
}

let activeCorePort: MessagePortMain | null = null;

/**
 * Broker the renderer ↔ core `MessagePort`.
 *
 * Main creates the channel, hands one end to the preload, and keeps the other
 * to serve requests from the in-process addon. Phase 4 moves the second end
 * into a `utilityProcess`; the renderer side does not change.
 */
export function setupCorePort(win: BrowserWindow): void {
  activeCorePort?.close();
  const { port1, port2 } = new MessageChannelMain();
  activeCorePort = port2;

  win.webContents.postMessage('basalt:core-port', null, [port1]);

  port2.on('message', (event: { data: unknown }) => {
    void serveFrame(port2, event.data as ArrayBuffer | ArrayBufferView);
  });
  port2.start();
}

async function serveFrame(
  port: MessagePortMain,
  data: ArrayBuffer | ArrayBufferView,
): Promise<void> {
  let frame;
  try {
    frame = decodeFrame(data);
  } catch (error) {
    console.error('[CorePort] malformed frame:', error);
    return;
  }
  if (frame.kind !== FrameKind.Request) return;

  const command = decodeCommandRequest(frame.payload);
  try {
    const bytes = nativeBridge.cachedBinary(command) ?? (await nativeBridge.invokeBinary(command, {}));
    port.postMessage(encodeFrame(FrameKind.Response, frame.requestId, bytes));
  } catch (error) {
    port.postMessage(encodeError(frame.requestId, String(error)));
  }
}
