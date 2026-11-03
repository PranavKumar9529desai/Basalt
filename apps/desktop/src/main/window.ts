import { app, BrowserWindow, Menu } from 'electron';
import path from 'node:path';
import fs from 'node:fs';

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
  // (ADR-076 addendum). `BASALT_NATIVE_FRAME=1` restores the OS frame for
  // troubleshooting compositor quirks (tiling, shadows, edge resize).
  const nativeFrame = process.env.BASALT_NATIVE_FRAME === '1';
  const win = new BrowserWindow({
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
    },
  });

  win.setMenuBarVisibility(false);

  // Route external links to system browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http:') || url.startsWith('https:')) {
      const { shell } = require('electron');
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Toggle DevTools with Ctrl+Shift+I (or Cmd+Shift+I on macOS)
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i') {
      win.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  return win;
}
