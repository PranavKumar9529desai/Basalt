import type { BrowserWindow } from 'electron';

/**
 * How the window is mapped into the compositor.
 *
 * Both intents reveal without activation so the window stays on its own
 * workspace while other work keeps focus. `bench` is the measurement launch
 * kind: it maps inactive earlier (at dom-ready) and keeps background throttling
 * off from boot so frame-based measurements work independently of the
 * user activating the window.
 */
export type RevealIntent = 'interactive' | 'bench';

/** Captured at bundle time the same way `benchSession.ts` reads it. */
export function resolveRevealIntent(): RevealIntent {
  return process.env.VITE_BENCH === '1' ? 'bench' : 'interactive';
}

/**
 * Owns when and how the window becomes visible. Every reveal path for the
 * primary window goes through here so the policy for a launch kind lives in
 * one place instead of being re-decided at each call site.
 */
export function wireWindowReveal(win: BrowserWindow, intent: RevealIntent): void {
  if (intent === 'bench') {
    // The bench profile still needs frames before a user interacts, while the
    // window stays off the user's workspace and unfocused: map without
    // activation and keep the renderer unthrottled from boot.
    win.webContents.backgroundThrottling = false;
    win.webContents.on('dom-ready', () => {
      if (win.isDestroyed()) return;
      win.showInactive();
    });
    return;
  }

  // Reveal with no activation request: the window lives on its own
  // workspace (Hyprland rule) while other work happens elsewhere.
  win.once('ready-to-show', () => win.showInactive());
}
