import { app, BrowserWindow, session } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { createApplicationWindow } from './window';
import { wireWindowLifecycle } from './lifecycle';
import { setupRpcRouter } from './rpc';
import { coreHost } from './coreHost';
import { benchSession, shouldExposeBenchGc } from './rpc/benchSession';
import {
  registerPrivilegedSchemes,
  setupAppProtocol,
  setupAssetProtocol,
  APP_INDEX_URL,
} from './protocol';
import { applyDevCsp, devServerUrl } from './csp';
import { guardWidgetNavigation, setupWidgetProtocol } from './widgetScheme';
import { applyGpuPreference, armGpuFallback, reportGpuState } from './gpuPreference';
import { applySessionSpellcheckLanguages } from './spellcheck';
import { disposeAppUpdater, getAppUpdater } from './updater';
import {
  type AppMode,
  readRuntimeMarker,
  removeRuntimeMarker,
  writeRuntimeMarker,
} from './runtimeMarker';

if (process.env.BASALT_USER_DATA_DIR) {
  app.setPath('userData', path.resolve(process.env.BASALT_USER_DATA_DIR));
}

// Register custom schemes as privileged before app.whenReady()
registerPrivilegedSchemes();
// 1. Functional switches only. Chromium's own defaults already cover the GPU
// path on every platform we ship (ANGLE is the default GL implementation on
// Linux, GPU rasterization is on wherever compositing is); hardcoding
// `--use-gl`/`--enable-gpu-rasterization`/`--enable-zero-copy` only pinned
// behaviour that the runtime decides better per device. What is left here is
// load-bearing: `SharedArrayBuffer` is required by the wasm workers.
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer,NetworkServiceInProcess');
// Automated benchmark launchers (scripts/agent/dev.ts and
// scripts/bench/memory-attribution.ts) set BASALT_V8_FLAGS so Chromium exposes
// `global.gc()` to the renderer. Chromium reads js-flags at startup; the gate
// keeps this instrument out of packaged release builds.
if (shouldExposeBenchGc()) {
  app.commandLine.appendSwitch('js-flags', '--expose-gc');
}
// Discrete-GPU opt-in (`BASALT_GPU=discrete`, or userData/gpu-preference.json),
// plus the raw `BASALT_RENDER_NODE` pin used when measuring one GPU. Both are
// no-ops unless asked for: the platform owns the default choice.
const gpuPreference = applyGpuPreference();
armGpuFallback(gpuPreference);
console.log(
  `[gpu] preference=${gpuPreference.mode} node=${gpuPreference.renderNode ?? 'default'} — ${gpuPreference.note}`,
);

// 2. Single-Instance Lock
const userDataDir = app.getPath('userData');
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  const existingMarker = readRuntimeMarker(userDataDir);
  if (!app.isPackaged) {
    console.error(
      `[Electron:SingleInstanceLock] Failed to acquire single-instance lock for userData: ${userDataDir}. ` +
        `Another instance (pid: ${existingMarker?.pid ?? 'unknown'}, mode: ${existingMarker?.mode ?? 'unknown'}) is currently running.`,
    );
    app.quit();
    process.exit(1);
  }
  app.quit();
  process.exit(0);
}

const appMode: AppMode = app.isPackaged
  ? 'packaged'
  : (process.env.BASALT_LAUNCH_MODE as AppMode) ||
    (process.env.BASALT_DEV_INSTANCE_ID || process.env.BASALT_AGENT_MODE === '1' ? 'agent' : 'dev');

const cdpPortStr =
  app.commandLine.getSwitchValue('remote-debugging-port') || process.env.BASALT_CDP_PORT;
const cdpPort = cdpPortStr ? parseInt(cdpPortStr, 10) : undefined;
let vitePort: number | undefined;
if (!app.isPackaged) {
  try {
    vitePort = parseInt(new URL(devServerUrl()).port, 10);
  } catch {
    // Ignore URL parse error
  }
}

writeRuntimeMarker({
  mode: appMode,
  cdpPort: Number.isFinite(cdpPort) ? cdpPort : undefined,
  vitePort: Number.isFinite(vitePort) ? vitePort : undefined,
  userData: userDataDir,
});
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
    mainWindow.show();
    mainWindow.focus();
  }
});

/** The core owns the active vault; main only mirrors the boot result for the
 *  asset protocol, so the window pump never reads `config.json`. */
function getActiveVaultRoot(): string | null {
  return coreHost.activeVaultRoot();
}

/**
 * Load the bundled renderer from its own origin. `app://` is what makes the CSP
 * a response header rather than a decoration; `file://` stays only as a logged
 * last resort for machines where the scheme fails to resolve.
 */
async function loadRendererBundle(win: BrowserWindow, indexPath: string): Promise<void> {
  try {
    await win.loadURL(APP_INDEX_URL);
  } catch (err) {
    console.error('[Renderer] app:// load failed', err);
    // A packaged build must never fall back to `file://`: that page cannot
    // carry response headers, so every CSP directive becomes inert while the
    // preload bridge stays live. Fail visibly instead, and keep the relaxed
    // fallback for dev only, where the policy is already permissive.
    if (app.isPackaged) {
      const detail = [
        'Basalt could not load its UI.',
        `URL: ${APP_INDEX_URL}`,
        `Error: ${String(err)}`,
        `app.getAppPath(): ${app.getAppPath()}`,
      ].join('\n');
      await win.loadURL(
        'data:text/html;charset=utf-8,' +
          encodeURIComponent(
            '<body style="font:14px monospace;background:#111;color:#eee;padding:24px;white-space:pre-wrap">' +
              detail +
              '</body>',
          ),
      );
      return;
    }
    await win.loadFile(indexPath);
  }
}

async function bootApplication() {
  void reportGpuState(gpuPreference.mode);
  applySessionSpellcheckLanguages(
    session.defaultSession,
    process.platform,
    undefined,
    app.getLocale(),
  );
  coreHost.start();
  mainWindow = createApplicationWindow();
  coreHost.setWindow(mainWindow);
  wireWindowLifecycle(mainWindow);

  // Forward renderer console logs to stdout for full terminal observability
  mainWindow.webContents.on('console-message', (details) => {
    console.log(`[Renderer Console] ${details.message} (${details.sourceId}:${details.lineNumber})`);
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
  // The updater defers its first background check by ~10s after window ready,
  // keeping cold-start TTI untouched.
  getAppUpdater().start();
  setupAssetProtocol(getActiveVaultRoot);
  // NOT `__dirname`: bun's bundler keeps `__dirname` pointing at the original
  // `src/main` directory, which does not exist on an installed machine.
  // `app.getAppPath()` is the asar root in a packaged build, and the Vite
  // build's output root in dev — the same base `loadFile` used before.
  const rendererSubdir =
    !app.isPackaged &&
    (process.env.VITE_BENCH === '1') &&
    fs.existsSync(path.join(app.getAppPath(), 'dist-bench/renderer/index.html'))
      ? 'dist-bench/renderer'
      : 'dist/renderer';
  const rendererRoot = path.join(app.getAppPath(), rendererSubdir);
  setupAppProtocol(rendererRoot);
  // Sandboxed widgets: `frame-ancestors` names the app origin in production and
  // the Vite origin in dev, since the widget is framed by whichever document is
  // the app.
  setupWidgetProtocol(
    app.isPackaged ? ['app:'] : ['app:', new URL(devServerUrl()).origin],
    getActiveVaultRoot,
  );
  // A sandboxed frame may always navigate itself; this is what keeps a widget
  // from turning `location = 'https://…'` into network egress.
  guardWidgetNavigation(mainWindow.webContents);

  // The preload registers its relay before page scripts run; the channel is
  // created per top-level navigation commit (`did-navigate`) so port transfer
  // overlaps HTML/JS loading instead of waiting for `dom-ready`, while still
  // re-brokering cleanly on reload.
  mainWindow.webContents.on('did-navigate', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      void coreHost.brokerPort(mainWindow);
    }
  });

  // Main receives only the lightweight lifecycle channel; hot renderer events
  // travel framed direct-port events outside Main.
  coreHost.onIndexingComplete(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    // Indexing just finished: the peak allocation is dead weight now. Trimming
    // off the interactive path keeps post-index RSS near the pre-index baseline
    // (ADR-091 allocator invariant).
    // Harness marker: `scripts/bench/memory-attribution.ts --wait-log` blocks
    // on this line so "idle" is measured after the index, not during it.
    console.log('[index] complete');
    setTimeout(() => coreHost.trim(), 2000);
  });

  // Blur is the only reliably idle moment: trim here instead of on a timer.
  mainWindow.on('blur', () => coreHost.trim());

  void coreHost.stats().then((stats) => console.log('[Core] ipc transport:', stats));
  // Renderer entry: packaged builds load the bundled assets directly.
  // Development keeps the dev-server-first behaviour (HMR) with a
  // built-bundle fallback, and never probes the network in a packaged app.
  if (app.isPackaged) {
    const packagedIndex = path.join(rendererRoot, 'index.html');
    console.log(`[Renderer] packaged index: ${packagedIndex} (exists=${fs.existsSync(packagedIndex)})`);
    await loadRendererBundle(mainWindow, packagedIndex);
  } else {
    const devUrl = devServerUrl();
    // Dev-only relaxed policy for the Vite origin (HMR needs `ws:`/inline).
    // `app://` responses keep the strict production header.
    applyDevCsp(session.defaultSession, devUrl);
    try {
      await mainWindow.loadURL(devUrl);
    } catch {
      const indexPath = path.join(rendererRoot, 'index.html');
      const indexExists = fs.existsSync(indexPath);
      console.log(`[Renderer] dev fallback: ${indexPath} (exists=${indexExists}), devUrl=${devUrl}`);
      if (indexExists) {
        await loadRendererBundle(mainWindow, indexPath);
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

app.on('will-quit', () => {
  removeRuntimeMarker(userDataDir, process.pid);
  disposeAppUpdater();
  benchSession.end();
  coreHost.shutdown();
});
