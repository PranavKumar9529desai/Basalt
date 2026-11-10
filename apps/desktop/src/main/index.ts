import { app, BrowserWindow } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { createApplicationWindow } from './window';
import { wireWindowLifecycle } from './lifecycle';
import { setupRpcRouter } from './rpc';
import { coreHost } from './coreHost';
import { registerAssetSchemes, setupAssetProtocol } from './protocol';
import { applyGpuPreference, armGpuFallback, reportGpuState } from './gpuPreference';

// Register custom schemes as privileged before app.whenReady()
registerAssetSchemes();
// 1. Functional switches only. Chromium's own defaults already cover the GPU
// path on every platform we ship (ANGLE is the default GL implementation on
// Linux, GPU rasterization is on wherever compositing is); hardcoding
// `--use-gl`/`--enable-gpu-rasterization`/`--enable-zero-copy` only pinned
// behaviour that the runtime decides better per device. What is left here is
// load-bearing: `SharedArrayBuffer` is required by the wasm workers.
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer,NetworkServiceInProcess');
// Discrete-GPU opt-in (`BASALT_GPU=discrete`, or userData/gpu-preference.json),
// plus the raw `BASALT_RENDER_NODE` pin used when measuring one GPU. Both are
// no-ops unless asked for: the platform owns the default choice.
const gpuPreference = applyGpuPreference();
armGpuFallback(gpuPreference);
console.log(
  `[gpu] preference=${gpuPreference.mode} node=${gpuPreference.renderNode ?? 'default'} — ${gpuPreference.note}`,
);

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

/** The core owns the active vault; main only mirrors the boot result for the
 *  asset protocol, so the window pump never reads `config.json`. */
function getActiveVaultRoot(): string | null {
  return coreHost.activeVaultPath;
}

async function bootApplication() {
  void reportGpuState(gpuPreference.mode);
  coreHost.start();
  mainWindow = createApplicationWindow();
  coreHost.setWindow(mainWindow);
  wireWindowLifecycle(mainWindow);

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
    if (mainWindow) void coreHost.brokerPort(mainWindow);
  });

  // Forward core events (`vault://*`) to the renderer. The core process owns
  // the producer; main only relays, and the preload owns the subscription.
  coreHost.onEvent((event, payload) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send(event, payload);
    // Indexing just finished: the peak allocation is dead weight now. Trimming
    // off the interactive path keeps post-index RSS near the pre-index baseline
    // (ADR-091 allocator invariant).
    if (event === 'vault://indexing-complete') {
      // Harness marker: `scripts/bench/memory-attribution.ts --wait-log` blocks
      // on this line so "idle" is measured after the index, not during it.
      console.log('[index] complete');
      setTimeout(() => coreHost.trim(), 2000);
    }
  });

  // Blur is the only reliably idle moment: trim here instead of on a timer.
  mainWindow.on('blur', () => coreHost.trim());

  void coreHost.stats().then((stats) => console.log('[Core] ipc transport:', stats));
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
        // A stale bundle looks exactly like a broken UI: no HMR, old CSS, old
        // components. Say it on screen — the main-process log is invisible.
        await mainWindow.webContents.executeJavaScript(`
          (() => {
            const banner = document.createElement('div');
            banner.textContent = 'Bundled renderer — dev server unreachable. Changes you make are NOT live. Start it with: bun run dev';
            banner.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;padding:6px 10px;font:12px/1.4 ui-sans-serif,system-ui,sans-serif;background:#7c2d12;color:#fff;text-align:center;pointer-events:none';
            document.body.appendChild(banner);
          })();
        `);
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

app.on('activate', async () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    await bootApplication();
  } else if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.on('will-quit', () => coreHost.shutdown());
