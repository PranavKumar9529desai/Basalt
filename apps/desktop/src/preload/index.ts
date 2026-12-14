import { contextBridge, ipcRenderer, webFrame } from 'electron';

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
  isWordMisspelled: (word: string): boolean => Boolean(word && webFrame.isWordMisspelled(word)),
  getWordSuggestions: (word: string): string[] => (word ? webFrame.getWordSuggestions(word) : []),
  setZoomFactor: (factor: number): void => {
    webFrame.setZoomFactor(factor);
  },
  getZoomFactor: (): number => webFrame.getZoomFactor(),
};

contextBridge.exposeInMainWorld('basalt', bridge);

/**
 * Core port relay.
 *
 * Main creates the `MessageChannelMain` and sends one end here; the renderer
 * asks for it by posting `basalt:core-ready` to its own window. `window.postMessage`
 * does not queue for a listener that has not attached, so both sides record
 * their state and the transfer happens on whichever arrives second.
 */
let pendingPort: MessagePort | null = null;
let rendererReady = false;

function transferPortIfReady(): void {
  if (!pendingPort || !rendererReady) return;
  const port = pendingPort;
  pendingPort = null;
  window.postMessage('basalt:core-port', '*', [port]);
}

ipcRenderer.on('basalt:core-port', (event) => {
  pendingPort = event.ports?.[0] ?? null;
  transferPortIfReady();
});

window.addEventListener('message', (event) => {
  if (event.source !== window || event.data !== 'basalt:core-ready') return;
  rendererReady = true;
  transferPortIfReady();
});
