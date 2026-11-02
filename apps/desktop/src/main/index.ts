import { app, BrowserWindow } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { createApplicationWindow } from './window';
import { setupCorePort, setupRpcRouter } from './rpc';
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

  // A failed top-level load renders Chromium's bare "Not Found" page, which is
  // indistinguishable from a broken bundle. Log the cause and replace the page
  // with a self-describing diagnostic so the missing path is visible on screen.
  mainWindow.webContents.on(
    'did-fail-load',
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame) return;
      console.error(
        `[Renderer] did-fail-load code=${errorCode} desc=${errorDescription} url=${validatedURL}`,
      );
      const detail = [
        'Basalt could not load its UI.',
        `URL: ${validatedURL}`,
        `Error: ${errorCode} ${errorDescription}`,
        `app.isPackaged: ${app.isPackaged}`,
        `app.getAppPath(): ${app.getAppPath()}`,
        `resourcesPath: ${process.resourcesPath}`,
      ].join('\n');
      const html =
        '<body style="font:14px monospace;background:#111;color:#eee;padding:24px;white-space:pre-wrap">' +
        detail +
        '</body>';
      const win = mainWindow;
      if (!win) return;
      void win.webContents.loadURL(
        'data:text/html;charset=utf-8,' + encodeURIComponent(html),
      );
    },
  );

  // Wire universal RPC router and streaming asset protocol
  setupRpcRouter(() => mainWindow);
  setupAssetProtocol(getActiveVaultRoot);

  // The preload registers its relay before page scripts run; the channel is
  // created per navigation because the renderer's port dies with the document.
  mainWindow.webContents.on('dom-ready', () => {
    if (mainWindow) setupCorePort(mainWindow);
  });

  // Forward Rust-emitted events (`vault://*`) to the renderer. Registration of
  // the actual listener happens in the preload (`plugin:event|listen` is
  // preload-local), so this side only has to deliver on the channel name.
  nativeBridge.setEventEmitter((event, payload) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send(event, payload);
    // Indexing just finished: the peak allocation is dead weight now. Trimming
    // off the interactive path keeps post-index RSS near the pre-index baseline
    // (ADR-091 allocator invariant).
    if (event === 'vault://indexing-complete') {
      setTimeout(() => {
        try {
          nativeBridge.trimMemory();
        } catch (e) {
          console.warn('[NativeBridge] trim after indexing failed:', e);
        }
      }, 2000);
    }
  });

  // Blur is the only reliably idle moment: trim here instead of on a timer.
  mainWindow.on('blur', () => {
    try {
      nativeBridge.trimMemory();
    } catch (e) {
      console.warn('[NativeBridge] trim on blur failed:', e);
    }
  });

  console.log('[NativeBridge] event transport:', nativeBridge.eventQueueStats());
  // Renderer entry: packaged builds load the bundled assets directly.
  // Development keeps the dev-server-first behaviour (HMR) with a
  // built-bundle fallback, and never probes the network in a packaged app.
  if (app.isPackaged) {
    // NOT `__dirname`: bun's bundler keeps `__dirname` pointing at the original
    // `src/main` directory, which does not exist on an installed machine.
    // `app.getAppPath()` is the asar root in a packaged build.
    const packagedIndex = path.join(app.getAppPath(), 'dist/renderer/index.html');
    console.log(`[Renderer] packaged index: ${packagedIndex} (exists=${fs.existsSync(packagedIndex)})`);
    await mainWindow.loadFile(packagedIndex);
  } else {
    const devUrl = process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:1425';
    try {
      await mainWindow.loadURL(devUrl);
    } catch {
      // `app.getAppPath()` is `apps/desktop`, where `bun run build:renderer`
      // emits `dist/renderer` — the same relative path the packaged app uses.
      const indexPath = path.join(app.getAppPath(), 'dist/renderer/index.html');
      const indexExists = fs.existsSync(indexPath);
      console.log(`[Renderer] dev fallback: ${indexPath} (exists=${indexExists}), devUrl=${devUrl}`);
      if (indexExists) {
        await mainWindow.loadFile(indexPath);
      } else {
        const missing = [
          `Basalt could not find a renderer bundle.`,
          `Dev server: ${devUrl} (not reachable)`,
          `Expected bundle: ${indexPath}`,
          ``,
          `Build it with: bun run build:renderer`,
        ].join('\n');
        await mainWindow.loadURL(
          'data:text/html;charset=utf-8,' +
            encodeURIComponent(
              '<body style="font:14px monospace;background:#111;color:#eee;padding:24px;white-space:pre-wrap">' +
                missing +
                '</body>',
            ),
        );
      }
    }
  }
}

app.whenReady().then(bootApplication);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
