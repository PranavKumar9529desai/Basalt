import { execFileSync } from 'node:child_process';
import { app } from 'electron';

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
  checkForUpdates(): Promise<{
    isUpdateAvailable?: boolean;
    updateInfo?: RawUpdateInfo;
  } | null>;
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
  /** Defaults to `app.getVersion()`; injected to verify up-to-date suppression. */
  currentVersion?: string;
  /** Defaults to a best-effort `codesign --verify` probe on macOS. */
  isMacCodeSigned?: () => boolean;
  /** Test seam for the lazy `electron-updater` import. */
  loadAutoUpdater?: () => Promise<ElectronAutoUpdaterLike>;
}

function normalizeVersion(version: string): string {
  const trimmed = version.trim();
  return trimmed.startsWith('v') || trimmed.startsWith('V') ? trimmed.slice(1) : trimmed;
}

export function releaseUrlFor(version: string): string {
  const normalized = normalizeVersion(version);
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
  const currentVersion = options.currentVersion ?? app.getVersion();
  const canAutoInstall =
    platform !== 'darwin' ||
    (options.isMacCodeSigned ?? detectMacCodeSigned)();

  let autoDownload = false;
  let autoInstallOnAppQuit = false;
  let loaded: ElectronAutoUpdaterLike | null = null;
  let loading: Promise<ElectronAutoUpdaterLike> | null = null;

  const load = (): Promise<ElectronAutoUpdaterLike> => {
    if (loaded) return Promise.resolve(loaded);
    if (!loading) {
      loading = (options.loadAutoUpdater ?? loadElectronAutoUpdater)()
        .then((updater) => {
          loaded = updater;
          updater.autoDownload = autoDownload;
          updater.autoInstallOnAppQuit = autoInstallOnAppQuit;
          return updater;
        })
        .catch((error: unknown) => {
          loading = null;
          throw error;
        });
    }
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
      if (!result) return null;
      if (result.isUpdateAvailable === false) return null;
      const info = result.updateInfo;
      if (!info?.version) return null;
      if (normalizeVersion(info.version) === normalizeVersion(currentVersion)) {
        return null;
      }
      return normalizeUpdateInfo(info);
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
