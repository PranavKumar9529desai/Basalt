import { contextBridge, ipcRenderer } from 'electron';

const BINARY_COMMANDS: Record<string, true> = {
  get_graph: true,
  get_vault_tree: true,
};

let callbackId = 0;
const callbacks = new Map<number, (payload: unknown) => void>();

function invokeRpc<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const channel = BINARY_COMMANDS[cmd] ? 'basalt:rpc_binary' : 'basalt:rpc';
  return ipcRenderer.invoke(channel, { cmd, args });
}

const bridge = {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
    return invokeRpc<T>(cmd, args);
  },
  listen: <T = unknown>(event: string, handler: (payload: T) => void): (() => void) => {
    const subscription = (_: unknown, payload: unknown) => handler(payload as T);
    ipcRenderer.on(event, subscription);
    return () => {
      ipcRenderer.removeListener(event, subscription);
    };
  },
  platform: process.platform,
};

contextBridge.exposeInMainWorld('basalt', bridge);

// Expose Tauri internals compatibility layer so existing @tauri-apps/api/core calls work unmodified
contextBridge.exposeInMainWorld('__TAURI_INTERNALS__', {
  invoke: (cmd: string, args?: Record<string, unknown>) => {
    return invokeRpc(cmd, args);
  },
  convertFileSrc: (filePath: string, protocol = 'asset') => `${protocol}://${encodeURIComponent(filePath)}`,
  transformCallback: (callback: (payload: unknown) => void) => {
    const id = ++callbackId;
    callbacks.set(id, callback);
    return id;
  },
  unregisterCallback: (id: number) => {
    callbacks.delete(id);
  },
  unregisterListener: (id: number) => {
    callbacks.delete(id);
  },
  metadata: {
    currentWindow: { label: 'main' },
    currentWebview: { windowLabel: 'main', label: 'main' },
  },
});

contextBridge.exposeInMainWorld('__TAURI_EVENT_PLUGIN_INTERNALS__', {
  unregisterListener: (_event: string, id: number) => {
    callbacks.delete(id);
  },
});
