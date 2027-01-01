import { app, BrowserWindow, shell } from 'electron';
import type { AppUpdateSnapshot } from '../../../../packages/platform/src/hostEndpoints';
import { requestFlushBeforeInstall } from './lifecycle';
import {
  createElectronUpdaterDriver,
  releaseUrlFor,
  type UpdaterDriver,
} from './updaterDriver';

export { createElectronUpdaterDriver };
export type { UpdateInfo } from './updaterDriver';
export type { UpdaterDriver };

export const INITIAL_CHECK_DELAY_MS = 10_000;
export const PERIODIC_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;

function normalizeVersion(version: string): string {
  const trimmed = version.trim();
  return trimmed.startsWith('v') || trimmed.startsWith('V') ? trimmed.slice(1) : trimmed;
}

function isSameVersion(a: string, b: string): boolean {
  return normalizeVersion(a) === normalizeVersion(b);
}

export function formatUpdateError(
  error: unknown,
  context: 'check' | 'download' | 'open' = 'check',
): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : String(error ?? '');
  const lower = raw.toLowerCase();
  const code =
    error && typeof error === 'object'
      ? String((error as { code?: unknown }).code ?? '').toLowerCase()
      : '';
  const offlineCodes = new Set([
    'enotfound',
    'eai_again',
    'econnrefused',
    'econnreset',
    'etimedout',
    'enetunreach',
    'ehostunreach',
    'econnaborted',
  ]);
  if (
    offlineCodes.has(code) ||
    /offline|err_internet_disconnected|err_name_not_resolved|err_connection_refused|err_connection_reset|err_connection_timed_out|err_connection_aborted|err_timed_out|err_network_changed|err_network_unreachable|err_address_unreachable|enotfound|econnrefused|econnreset|etimedout|enetunreach|ehostunreach|econnaborted|eai_again|connection refused|connection reset|connection timed out|connection aborted|network unreachable|host unreachable|name resolution|network error|getaddrinfo|fetch failed|socket hang up|timed? ?out/.test(
      lower,
    )
  ) {
    return "You're offline or GitHub could not be reached. Check your internet connection and try again.";
  }
  if (/rate.?limit|too many requests/.test(lower)) {
    return 'GitHub is temporarily rate-limiting requests. Try again later.';
  }
  if (/checksum|sha512|sha256|integrity|verification failed/.test(lower)) {
    return 'The downloaded update could not be verified. Try again.';
  }
  if (
    /\b404\b|cannot find channel|channel[^\n]*not found|no published versions|latest[^\s]*\.ya?ml[^\n]*not found/.test(
      lower,
    )
  ) {
    return 'Update information for this release is unavailable. Try again later.';
  }
  if (context === 'download') return 'Could not download the update.';
  if (context === 'open') return 'Could not open the release page.';
  return 'Could not check for updates.';
}

function logUpdateError(context: 'check' | 'download' | 'open', error: unknown): void {
  console.warn(`[Updater] ${context} failed:`, error);
}

function freezeSnapshot(snapshot: AppUpdateSnapshot): AppUpdateSnapshot {
  return Object.freeze({ ...snapshot });
}

export interface AppUpdaterOptions {
  driver: UpdaterDriver;
  currentVersion: string;
  openUrl: (url: string) => void | Promise<void>;
  flushBeforeInstall: () => Promise<boolean>;
  emit: (snapshot: AppUpdateSnapshot) => void;
  initialAutoCheckUpdates?: boolean;
}

export class AppUpdater {
  private readonly driver: UpdaterDriver;
  private readonly currentVersion: string;
  private readonly openUrl: (url: string) => void | Promise<void>;
  private readonly flushBeforeInstall: () => Promise<boolean>;
  private readonly emit: (snapshot: AppUpdateSnapshot) => void;
  private snapshot: AppUpdateSnapshot;
  private started = false;
  private disposed = false;
  private initialTimer: ReturnType<typeof setTimeout> | null = null;
  private periodicTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: AppUpdaterOptions) {
    this.driver = options.driver;
    this.currentVersion = options.currentVersion;
    this.openUrl = options.openUrl;
    this.flushBeforeInstall = options.flushBeforeInstall;
    this.emit = options.emit;
    this.driver.autoDownload = false;
    this.driver.autoInstallOnAppQuit = false;
    this.snapshot = freezeSnapshot({
      status: 'idle',
      currentVersion: options.currentVersion,
      availableVersion: null,
      releaseDate: null,
      releaseNotes: null,
      releaseUrl: null,
      progress: null,
      error: null,
      autoCheckUpdates: options.initialAutoCheckUpdates ?? true,
      canAutoInstall: this.driver.canAutoInstall,
      supported: this.driver.supported,
    });
  }

  getState(): AppUpdateSnapshot {
    return this.snapshot;
  }

  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    this.scheduleChecks();
  }

  async checkForUpdates(options: { manual?: boolean } = {}): Promise<AppUpdateSnapshot> {
    const manual = options.manual ?? false;
    if (this.disposed || !this.driver.supported) return this.snapshot;
    const current = this.snapshot;
    if (
      current.status === 'checking' ||
      current.status === 'downloading' ||
      current.status === 'downloaded'
    ) {
      return current;
    }

    const previous = current;
    this.update({ status: 'checking', error: null });
    try {
      const info = await this.driver.checkForUpdates();
      if (this.disposed) return this.snapshot;
      if (info && info.version && !isSameVersion(info.version, this.currentVersion)) {
        return this.update({
          status: 'available',
          availableVersion: info.version,
          releaseDate: info.releaseDate ?? null,
          releaseNotes: info.releaseNotes ?? null,
          releaseUrl: info.releaseUrl ?? releaseUrlFor(info.version),
          progress: null,
          error: null,
        });
      }
      return this.update({
        status: 'idle',
        availableVersion: null,
        releaseDate: null,
        releaseNotes: null,
        releaseUrl: null,
        progress: null,
        error: null,
      });
    } catch (error) {
      if (this.disposed) return this.snapshot;
      logUpdateError('check', error);
      if (manual) {
        return this.update({
          status: 'error',
          progress: null,
          error: formatUpdateError(error, 'check'),
        });
      }
      if (previous.status === 'available' || previous.status === 'downloaded') {
        return this.update({ ...previous, error: null });
      }
      return this.update({
        status: 'idle',
        availableVersion: null,
        releaseDate: null,
        releaseNotes: null,
        releaseUrl: null,
        progress: null,
        error: null,
      });
    }
  }

  async downloadUpdate(): Promise<AppUpdateSnapshot> {
    if (this.disposed || !this.driver.supported) return this.snapshot;
    const current = this.snapshot;
    if (current.status === 'downloading' || current.status === 'downloaded') {
      return current;
    }
    if (!current.availableVersion) return current;
    const availableVersion = current.availableVersion;
    const isRetry = current.status === 'error';
    this.update({ status: 'downloading', progress: 0, error: null });
    try {
      if (isRetry) {
        const refreshed = await this.driver.checkForUpdates();
        if (this.disposed) return this.snapshot;
        if (
          !refreshed ||
          !refreshed.version ||
          isSameVersion(refreshed.version, this.currentVersion)
        ) {
          return this.update({
            status: 'idle',
            availableVersion: null,
            releaseDate: null,
            releaseNotes: null,
            releaseUrl: null,
            progress: null,
            error: null,
          });
        }
        this.update({
          availableVersion: refreshed.version,
          releaseDate: refreshed.releaseDate ?? null,
          releaseNotes: refreshed.releaseNotes ?? null,
          releaseUrl: refreshed.releaseUrl ?? releaseUrlFor(refreshed.version),
          progress: 0,
        });
      }
      await this.driver.downloadUpdate((percent) => {
        if (this.disposed) return;
        if (this.snapshot.status !== 'downloading') return;
        const clamped = Math.max(0, Math.min(100, percent));
        this.update({ progress: clamped });
      });
      if (this.disposed) return this.snapshot;
      if (this.snapshot.status !== 'downloading') return this.snapshot;
      return this.update({ status: 'downloaded', progress: 100, error: null });
    } catch (error) {
      if (this.disposed) return this.snapshot;
      logUpdateError('download', error);
      return this.update({
        status: 'error',
        availableVersion: this.snapshot.availableVersion ?? availableVersion,
        progress: null,
        error: formatUpdateError(error, 'download'),
      });
    }
  }

  async installUpdate(): Promise<AppUpdateSnapshot> {
    if (this.disposed || !this.driver.supported) return this.snapshot;
    const current = this.snapshot;
    const releaseUrl =
      current.releaseUrl ??
      (current.availableVersion ? releaseUrlFor(current.availableVersion) : null);
    if (!this.driver.canAutoInstall) {
      if (!releaseUrl) return current;
      try {
        await this.openUrl(releaseUrl);
        return this.snapshot;
      } catch (error) {
        logUpdateError('open', error);
        return this.update({ error: formatUpdateError(error, 'open') });
      }
    }
    if (current.status !== 'downloaded') return current;

    let flushed = false;
    try {
      flushed = await this.flushBeforeInstall();
    } catch {
      flushed = false;
    }
    if (this.disposed) return this.snapshot;
    if (!flushed) {
      return this.update({
        status: 'downloaded',
        error:
          'Could not save your work. The update was not installed; your edits are safe.',
      });
    }
    this.update({ error: null });
    this.driver.quitAndInstall();
    return this.snapshot;
  }

  setAutoCheck(enabled: boolean): AppUpdateSnapshot {
    if (this.disposed) return this.snapshot;
    const next = Boolean(enabled);
    if (next === this.snapshot.autoCheckUpdates) return this.snapshot;
    const snapshot = this.update({ autoCheckUpdates: next });
    this.scheduleChecks();
    return snapshot;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearTimers();
    this.driver.dispose?.();
  }

  private update(patch: Partial<AppUpdateSnapshot>): AppUpdateSnapshot {
    if (this.disposed) return this.snapshot;
    this.snapshot = freezeSnapshot({ ...this.snapshot, ...patch });
    this.emit(this.snapshot);
    return this.snapshot;
  }

  private scheduleChecks(): void {
    this.clearTimers();
    if (
      this.disposed ||
      !this.started ||
      !this.driver.supported ||
      !this.snapshot.autoCheckUpdates
    ) {
      return;
    }
    this.initialTimer = setTimeout(() => {
      this.initialTimer = null;
      if (
        this.disposed ||
        !this.started ||
        !this.driver.supported ||
        !this.snapshot.autoCheckUpdates
      ) {
        return;
      }
      void this.checkForUpdates({ manual: false });
      this.periodicTimer = setInterval(() => {
        void this.checkForUpdates({ manual: false });
      }, PERIODIC_CHECK_INTERVAL_MS);
    }, INITIAL_CHECK_DELAY_MS);
  }

  private clearTimers(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
  }
}

function primaryWindow(): BrowserWindow | null {
  const windows = BrowserWindow.getAllWindows();
  return windows.find((win) => !win.isDestroyed()) ?? null;
}

let defaultUpdater: AppUpdater | null = null;

export function getAppUpdater(): AppUpdater {
  if (defaultUpdater) return defaultUpdater;
  defaultUpdater = new AppUpdater({
    driver: createElectronUpdaterDriver(),
    currentVersion: app.getVersion(),
    openUrl: (url) => shell.openExternal(url),
    flushBeforeInstall: () => requestFlushBeforeInstall(primaryWindow()),
    emit: (snapshot) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
          win.webContents.send('app://update-state', snapshot);
        }
      }
    },
  });
  return defaultUpdater;
}

export function disposeAppUpdater(): void {
  defaultUpdater?.dispose();
  defaultUpdater = null;
}
