import path from 'node:path';
import fs from 'node:fs';

export interface CoreAddon {
  initApp(): string;
  trimMemory(): void;
  invoke(command: string, payload: unknown): Promise<unknown>;
  invokeCoded(command: string, payload: unknown): Promise<unknown>;
  invokeBytesCoded(command: string, payload: unknown, bytes: Buffer): Promise<unknown>;
  invokeBinary(command: string, payload: unknown): Promise<Buffer>;
  cachedBinary(command: string): Buffer | null;
  setEventEmitter(callback: (err: Error | null, envelope: { event: string; payload: unknown }) => void): void;
  eventQueueStats(): string;
  ipcStats(): string;
  setIpcStatsEnabled(enabled: boolean): void;
}

/**
 * Locate the native addon from the core process.
 *
 * The bundle lives at `dist/core/index.cjs`; in a packaged app the addon is an
 * `extraResource` at `process.resourcesPath/native/`, never inside the asar.
 */
export function loadAddon(): CoreAddon {
  const fromMain = process.argv[2];
  const resourcesPath =
    (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ?? '';
  const candidates = [
    ...(fromMain ? [fromMain] : []),
    path.join(resourcesPath, 'native/libbasalt.node'),
    path.join(resourcesPath, 'native/basalt.node'),
    path.resolve(__dirname, '../../../../target/release/libbasalt.node'),
    path.resolve(__dirname, '../../../../target/release/basalt.node'),
    path.resolve(__dirname, '../../../../target/debug/libbasalt.node'),
    path.resolve(__dirname, '../../../../target/debug/basalt.node'),
  ];
  const resolved = candidates.find((candidate) => fs.existsSync(candidate));
  if (!resolved) {
    throw new Error(`[Core] libbasalt.node not found in:\n${candidates.join('\n')}`);
  }
  console.log(`[Core] addon ${resolved}`);
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- a .node addon is loaded by path; ESM import cannot resolve it
  return require(resolved) as CoreAddon;
}
