import { app, BrowserWindow } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { createApplicationWindow } from './window';
import { setupRpcRouter } from './rpc';
import { nativeBridge } from './rpc/nativeBridge';
import { registerAssetSchemes, setupAssetProtocol } from './protocol';

// Register custom schemes as privileged before app.whenReady()
registerAssetSchemes();
// 1. Hardware & Engine Optimization Flags (Obsidian & VS Code Parity)
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer,NetworkServiceInProcess');
app.commandLine.appendSwitch('use-gl', 'angle');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');

// 2. Single-Instance Lock
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
  process.exit(0);
}
process.on('uncaughtException', (err) => {
  console.error('[Electron:UncaughtException]', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[Electron:UnhandledRejection]', reason);
});
app.on('render-process-gone', (_event, _webContents, details) => {
  console.error('[Electron:RenderProcessGone]', details);
});
app.on('child-process-gone', (_event, details) => {
  console.error('[Electron:ChildProcessGone]', details);
});

let mainWindow: BrowserWindow | null = null;

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

function getActiveVaultRoot(): string | null {
  try {
    const configPath = path.join(
      process.env.HOME || '',
      '.local/share/com.basalt.desktop/config.json',
    );
    if (fs.existsSync(configPath)) {
      const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      return cfg.last_vault || null;
    }
  } catch {}
  return null;
}

async function bootApplication() {
  mainWindow = createApplicationWindow();

  // Forward renderer console logs to stdout for full terminal observability
  mainWindow.webContents.on('console-message', (_event, _level, message, line, sourceId) => {
    console.log(`[Renderer Console] ${message} (${sourceId}:${line})`);
  });

  // Wire universal RPC router and streaming asset protocol
  setupRpcRouter(() => mainWindow);
  setupAssetProtocol(getActiveVaultRoot);

  // Forward Rust-emitted events (`vault://*`) to the renderer. Replaces the
  // Tauri emitter; the preload exposes `basalt.listen(event, handler)` which
  // is backed by `ipcRenderer.on`.
  nativeBridge.setEventEmitter((event, payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(event, payload);
    }
  });
  // Connect to Vite dev server or production bundle
  const devUrl = process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:1425';
  try {
    await mainWindow.loadURL(devUrl);
  } catch {
    const indexPath = path.resolve(__dirname, '../../../apps/tauri/dist/index.html');
    if (fs.existsSync(indexPath)) {
      await mainWindow.loadFile(indexPath);
    } else {
      await mainWindow.loadURL(`data:text/html,<h2>Waiting for Vite dev server at ${devUrl}...</h2>`);
    }
  }
}

app.whenReady().then(bootApplication);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
