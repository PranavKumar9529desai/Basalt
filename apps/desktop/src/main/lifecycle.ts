import { app, BrowserWindow } from 'electron';

type CloseState = 'idle' | 'flushing' | 'ready_to_close';

const QUIT_FLUSH_SAFETY_TIMEOUT_MS = 1500;

let closeState: CloseState = 'idle';
let isAppQuitting = false;
let safetyTimer: NodeJS.Timeout | null = null;

// Track whether the application is intentionally quitting (Cmd+Q, dock quit, or app.quit())
app.on('before-quit', () => {
  isAppQuitting = true;
});

/**
 * Reset lifecycle state, e.g. when a new window is created on macOS activate.
 */
export function resetWindowLifecycleState(): void {
  closeState = 'idle';
  if (safetyTimer) {
    clearTimeout(safetyTimer);
    safetyTimer = null;
  }
}

/**
 * Intercept window close to allow the renderer to flush dirty documents
 * and the workspace layout snapshot before the process terminates.
 */
export function wireWindowLifecycle(win: BrowserWindow): void {
  resetWindowLifecycleState();

  win.on('close', (e) => {
    // 1. If already flushed and confirmed, allow native closure
    if (closeState === 'ready_to_close') {
      return;
    }

    e.preventDefault();

    // 2. Ignore redundant clicks while flush is already in progress
    if (closeState === 'flushing') {
      return;
    }

    // 3. Fast-path: if renderer is crashed or destroyed, close immediately
    if (win.webContents.isCrashed() || win.isDestroyed()) {
      closeState = 'ready_to_close';
      win.destroy();
      return;
    }

    closeState = 'flushing';

    // 4. Main-Process Safety Ceiling: force-close if renderer hangs or deadlocks
    safetyTimer = setTimeout(() => {
      console.warn('[Lifecycle] Renderer flush timed out; force-closing window');
      closeState = 'ready_to_close';
      if (isAppQuitting) {
        win.destroy();
        app.quit();
      } else {
        win.destroy();
      }
    }, QUIT_FLUSH_SAFETY_TIMEOUT_MS);

    // 5. Ask webview to flush all dirty documents and workspace snapshot
    try {
      win.webContents.send('app://request-close');
    } catch (err) {
      console.error('[Lifecycle] Failed to send app://request-close:', err);
      closeState = 'ready_to_close';
      win.destroy();
    }
  });
}

/**
 * Called by RPC when the renderer finishes flushBeforeQuit.
 */
export function handleFlushAndClose(win?: BrowserWindow | null): void {
  if (safetyTimer) {
    clearTimeout(safetyTimer);
    safetyTimer = null;
  }

  closeState = 'ready_to_close';

  if (!win || win.isDestroyed()) {
    if (isAppQuitting) app.quit();
    return;
  }

  if (isAppQuitting) {
    win.destroy();
    app.quit();
  } else {
    win.close();
  }
}
