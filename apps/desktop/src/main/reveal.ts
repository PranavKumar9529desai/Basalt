import type { BrowserWindow } from 'electron';

/**
 * How the window is mapped into the compositor.
 *
 * `interactive` keeps the no-focus-steal policy: reveal on first paint without
 * activation. `bench` exists because frame-based measurements need delivered
 * frames: an inactive window parked on a non-visible workspace gets no
 * `wl_surface.frame` callbacks on native Wayland, starving rAF so the
 * first-frame stages measure the compositor instead of the app.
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
    // The bench profile is the only launch kind that needs frames before a
    // user interacts: show and focus as soon as the document is ready, and
    // keep the renderer unthrottled from the start (the bench session used to
    // enable this only after a bench command arrived, which is after boot).
    win.webContents.backgroundThrottling = false;
    win.webContents.on('dom-ready', () => {
      if (win.isDestroyed()) return;
      win.show();
      win.focus();
    });
    return;
  }

  // Reveal with no activation request: the window lives on its own
  // workspace (Hyprland rule) while other work happens elsewhere.
  win.once('ready-to-show', () => win.showInactive());
}
