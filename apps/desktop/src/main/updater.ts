import { execFileSync } from 'node:child_process';
import { app, BrowserWindow, shell } from 'electron';
import type { AppUpdateSnapshot } from '../../../../packages/platform/src/hostEndpoints';
import { requestFlushBeforeInstall } from './lifecycle';

export const INITIAL_CHECK_DELAY_MS = 10_000;
export const PERIODIC_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;
export const RELEASES_PAGE_URL = 'https://github.com/PranavKumar9529desai/Basalt/releases';
const RELEASE_TAG_BASE_URL = `${RELEASES_PAGE_URL}/tag/`;

export interface UpdateInfo {
  readonly version: string;
  readonly releaseDate?: string | null;
  readonly releaseNotes?: string | null;
  readonly releaseUrl?: string | null;
}

/**
 * Narrow injectable seam over `electron-updater`. The updater owns all state,
 * scheduling and error policy; the driver owns the vendor wiring and platform
 * capability facts.
 */
export interface UpdaterDriver {
  readonly supported: boolean;
  readonly canAutoInstall: boolean;
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  checkForUpdates(): Promise<UpdateInfo | null>;
  downloadUpdate(onProgress: (percent: number) => void): Promise<void>;
  quitAndInstall(): void;
  dispose?(): void;
}

interface RawUpdateInfo {
  readonly version: string;
  readonly releaseDate?: string | null;
  readonly releaseNotes?:
    | string
    | Array<{ readonly version: string; readonly note: string | null }>
    | null;
}

interface ElectronAutoUpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  checkForUpdates(): Promise<{ updateInfo?: RawUpdateInfo } | null>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(): void;
  on(event: 'download-progress', listener: (info: { percent?: number }) => void): void;
  removeListener?(
    event: 'download-progress',
    listener: (info: { percent?: number }) => void,
  ): void;
}

export interface ElectronUpdaterDriverOptions {
  /** Defaults to Electron's `app.isPackaged`. */
  packaged?: boolean;
  /** Defaults to `process.platform`; injected for platform-fallback tests. */
  platform?: NodeJS.Platform;
  /** Defaults to a best-effort `codesign --verify` probe on macOS. */
  isMacCodeSigned?: () => boolean;
  /** Test seam for the lazy `electron-updater` import. */
  loadAutoUpdater?: () => Promise<ElectronAutoUpdaterLike>;
}

function releaseUrlFor(version: string): string {
  const normalized = version.startsWith('v') ? version.slice(1) : version;
  return `${RELEASE_TAG_BASE_URL}v${normalized}`;
}

function normalizeReleaseNotes(raw: RawUpdateInfo['releaseNotes']): string | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (Array.isArray(raw)) {
    const notes = raw
      .map((entry) => (entry.note ?? '').trim())
      .filter((note) => note.length > 0);
    return notes.length > 0 ? notes.join('\n\n') : null;
  }
  return null;
}

function normalizeUpdateInfo(raw: RawUpdateInfo): UpdateInfo {
  return {
    version: raw.version,
    releaseDate: raw.releaseDate ?? null,
    releaseNotes: normalizeReleaseNotes(raw.releaseNotes),
    releaseUrl: releaseUrlFor(raw.version),
  };
}

function detectMacCodeSigned(): boolean {
  try {
    const exe = app.getPath('exe');
    execFileSync('codesign', ['--verify', '--deep', '--strict', exe], {
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function createInertDriver(): UpdaterDriver {
  let autoDownload = false;
  let autoInstallOnAppQuit = false;
  return {
    supported: false,
    canAutoInstall: false,
    get autoDownload() {
      return autoDownload;
    },
    set autoDownload(value: boolean) {
      autoDownload = value;
    },
    get autoInstallOnAppQuit() {
      return autoInstallOnAppQuit;
    },
    set autoInstallOnAppQuit(value: boolean) {
      autoInstallOnAppQuit = value;
    },
    async checkForUpdates() {
      return null;
    },
    async downloadUpdate() {},
    quitAndInstall() {},
    dispose() {},
  };
}

async function loadElectronAutoUpdater(): Promise<ElectronAutoUpdaterLike> {
  const module = await import('electron-updater');
  return module.autoUpdater as unknown as ElectronAutoUpdaterLike;
}

/**
 * Production driver: lazily wraps `electron-updater` only in packaged builds.
 * Unpackaged/dev runs report `supported: false` and skip importing it.
 */
export function createElectronUpdaterDriver(
  options: ElectronUpdaterDriverOptions = {},
): UpdaterDriver {
  const packaged = options.packaged ?? app.isPackaged;
  if (!packaged) return createInertDriver();

  const platform = options.platform ?? process.platform;
  const canAutoInstall =
    platform !== 'darwin' ||
    (options.isMacCodeSigned ?? detectMacCodeSigned)();

  let autoDownload = false;
  let autoInstallOnAppQuit = false;
  let loaded: ElectronAutoUpdaterLike | null = null;
  let loading: Promise<ElectronAutoUpdaterLike> | null = null;

  const load = (): Promise<ElectronAutoUpdaterLike> => {
    if (loaded) return Promise.resolve(loaded);
    loading ??= (options.loadAutoUpdater ?? loadElectronAutoUpdater)().then(
      (updater) => {
        loaded = updater;
        updater.autoDownload = autoDownload;
        updater.autoInstallOnAppQuit = autoInstallOnAppQuit;
        return updater;
      },
    );
    return loading;
  };

  return {
    supported: true,
    canAutoInstall,
    get autoDownload() {
      return autoDownload;
    },
    set autoDownload(value: boolean) {
      autoDownload = value;
      if (loaded) loaded.autoDownload = value;
    },
    get autoInstallOnAppQuit() {
      return autoInstallOnAppQuit;
    },
    set autoInstallOnAppQuit(value: boolean) {
      autoInstallOnAppQuit = value;
      if (loaded) loaded.autoInstallOnAppQuit = value;
    },
    async checkForUpdates() {
      const updater = await load();
      const result = await updater.checkForUpdates();
      if (!result?.updateInfo) return null;
      return normalizeUpdateInfo(result.updateInfo);
    },
    async downloadUpdate(onProgress) {
      const updater = await load();
      const listener = (info: { percent?: number }) => {
        if (typeof info?.percent === 'number' && Number.isFinite(info.percent)) {
          onProgress(info.percent);
        }
      };
      updater.on('download-progress', listener);
      try {
        await updater.downloadUpdate();
      } finally {
        updater.removeListener?.('download-progress', listener);
      }
    },
    quitAndInstall() {
      loaded?.quitAndInstall();
    },
    dispose() {
      loaded = null;
      loading = null;
    },
  };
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
    'etimedout',
    'enetunreach',
    'ehostunreach',
    'econnaborted',
  ]);
  if (
    offlineCodes.has(code) ||
    /offline|err_internet_disconnected|err_name_not_resolved|network error|getaddrinfo|fetch failed|socket hang up/.test(
      lower,
    )
  ) {
    return "You're offline or GitHub could not be reached. Check your internet connection and try again.";
  }
  if (/rate.?limit|too many requests/.test(lower)) {
    return 'GitHub is temporarily rate-limiting requests. Try again later.';
  }
  if (raw.trim()) return raw;
  if (context === 'download') return 'Could not download the update.';
  if (context === 'open') return 'Could not open the release page.';
  return 'Could not check for updates.';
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
      if (info) {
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
    this.update({ status: 'downloading', progress: 0, error: null });
    try {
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
      return this.update({
        status: 'error',
        availableVersion,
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
