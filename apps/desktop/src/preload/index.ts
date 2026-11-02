import { contextBridge, ipcRenderer } from 'electron';

/**
 * The only renderer-facing host surface: `window.basalt`.
 *
 * Consumed exclusively through `@workspace/platform`, which owns the typed API
 * (commands, events, clipboard, shell, window chrome). Nothing here emulates a
 * third-party SDK — the preload is the transport, not an adapter layer.
 */

const BINARY_COMMANDS: Record<string, true> = {
  get_graph: true,
  get_vault_tree: true,
};

const bridge = {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
    const channel = BINARY_COMMANDS[cmd] ? 'basalt:rpc_binary' : 'basalt:rpc';
    return ipcRenderer.invoke(channel, { cmd, args });
  },
  listen: <T = unknown>(event: string, handler: (payload: T) => void): (() => void) => {
    const subscription = (_e: unknown, payload: unknown) => handler(payload as T);
    ipcRenderer.on(event, subscription);
    return () => {
      ipcRenderer.removeListener(event, subscription);
    };
  },
  platform: process.platform,
};

contextBridge.exposeInMainWorld('basalt', bridge);
