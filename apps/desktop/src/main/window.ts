import { app, BrowserWindow, Menu, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { APP_ORIGIN } from './protocol';
import { devServerUrl } from './csp';

export function createApplicationWindow(): BrowserWindow {
  const isMac = process.platform === 'darwin';

  // 1. Permanently remove the default Chromium OS application menu
  Menu.setApplicationMenu(null);

  // 2. Resolve preload path across dev and production ASAR
  const appPath = app.getAppPath();
  const preloadCandidates = [
    path.join(appPath, 'dist/preload/index.cjs'),
    path.resolve(__dirname, '../preload/index.cjs'),
    path.resolve(__dirname, '../../dist/preload/index.cjs'),
    path.join(process.resourcesPath ?? '', 'app.asar.unpacked/dist/preload/index.cjs'),
  ];

  let resolvedPreload = preloadCandidates[0];
  for (const candidate of preloadCandidates) {
    if (fs.existsSync(candidate)) {
      resolvedPreload = candidate;
      break;
    }
  }

  // 3. Create window with platform-specific chrome
  // Obsidian parity: every platform is frameless with in-app caption buttons
  // (ADR-043 addendum). `BASALT_NATIVE_FRAME=1` restores the OS frame for
  // troubleshooting compositor quirks (tiling, shadows, edge resize).
  const nativeFrame = process.env.BASALT_NATIVE_FRAME === '1';
  const win = new BrowserWindow({
    title: 'Basalt',
    show: false,
    width: 1280,
    height: 860,
    minWidth: 800,
    minHeight: 600,
    backgroundColor: '#141416', // Dark background eliminates first-paint white flash
    frame: nativeFrame,
    titleBarStyle: nativeFrame ? 'default' : (isMac ? 'hiddenInset' : 'hidden'),
    autoHideMenuBar: true,       // Never show menu bar on Alt key
    webPreferences: {
      preload: resolvedPreload,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });

  win.setMenuBarVisibility(false);

  // External links open in the system browser; nothing else gets a window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http:') || url.startsWith('https:')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // A pasted `<a href>` inside a note must never navigate the app away from its
  // own document. Only the app origin (and the dev server in dev) may be the
  // top-level document; `http(s)` goes to the system browser; the rest is
  // dropped. Mirrors the `setWindowOpenHandler` policy above.
  const devOrigin = app.isPackaged ? null : new URL(devServerUrl()).origin;
  win.webContents.on('will-navigate', (event, url) => {
    let origin: string;
    try {
      origin = new URL(url).origin;
    } catch {
      event.preventDefault();
      return;
    }
    if (origin === APP_ORIGIN || origin === devOrigin) return;

    event.preventDefault();
    if (origin.startsWith('http:') || origin.startsWith('https:')) {
      void shell.openExternal(url);
    }
  });

  // Toggle DevTools with Ctrl+Shift+I (or Cmd+Shift+I on macOS)
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i') {
      win.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  // Reveal with no activation request: the window lives on its own
  // workspace (Hyprland rule) while other work happens elsewhere.
  win.once('ready-to-show', () => win.showInactive());

  return win;
}
