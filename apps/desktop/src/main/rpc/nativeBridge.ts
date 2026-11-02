import { app } from 'electron';
import path from 'node:path';
import fs from 'node:fs';

type EventEnvelope = { event: string; payload: unknown };
type EventSink = (err: Error | null, envelope: EventEnvelope) => void;

interface BasaltNativeAddon {
  initApp(): string;
  trimMemory(): void;
  invoke(command: string, payload: unknown): Promise<unknown>;
  invokeBinary(command: string, payload: unknown): Promise<Buffer>;
  cachedBinary(command: string): Buffer | null;
  setEventEmitter(callback: EventSink): void;
  eventQueueStats(): string;
}

function resolveNativeBinary(): BasaltNativeAddon {
  const appPath = app.getAppPath();
  const candidates = [
    path.resolve(__dirname, '../../../../../target/release/libbasalt.node'),
    path.resolve(__dirname, '../../../../../target/release/basalt.node'),
    path.resolve(__dirname, '../../../../../target/debug/libbasalt.node'),
    path.resolve(__dirname, '../../../../../target/debug/basalt.node'),
    path.resolve(appPath, '../../target/release/libbasalt.node'),
    path.resolve(appPath, '../../target/release/basalt.node'),
    path.resolve(appPath, '../../target/debug/libbasalt.node'),
    path.resolve(appPath, '../../target/debug/basalt.node'),
    path.join(process.resourcesPath ?? '', 'native/libbasalt.node'),
    path.join(process.resourcesPath ?? '', 'native/basalt.node'),
    path.join(process.resourcesPath ?? '', 'app.asar.unpacked/native/libbasalt.node'),
    path.join(process.resourcesPath ?? '', 'app.asar.unpacked/native/basalt.node'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return require(candidate) as BasaltNativeAddon;
    }
  }

  throw new Error(`[NativeBridge] Could not resolve basalt.node native addon in:\n${candidates.join('\n')}`);
}

class NativeBridge {
  private addon: BasaltNativeAddon | null = null;

  private getAddon(): BasaltNativeAddon {
    if (!this.addon) {
      this.addon = resolveNativeBinary();
      console.log(`[NativeBridge] ${this.addon.initApp()}`);
    }
    return this.addon;
  }

  async invoke(command: string, payload: unknown = {}): Promise<unknown> {
    return this.getAddon().invoke(command, payload);
  }

  async invokeBinary(command: string, payload: unknown = {}): Promise<Buffer> {
    return this.getAddon().invokeBinary(command, payload);
  }

  /** Cached snapshot bytes, or null on a miss. */
  cachedBinary(command: string): Buffer | null {
    return this.getAddon().cachedBinary(command) ?? null;
  }

  trimMemory(): void {
    this.getAddon().trimMemory();
  }

  /** JSON health of the Rust→renderer event transport (capacity / dropped). */
  eventQueueStats(): string {
    return this.getAddon().eventQueueStats();
  }

  /**
   * Install the Rust-to-renderer event sink. The N-API threadsafe function
   * uses `ErrorStrategy::CalleeHandled`, so the callback receives `(err, envelope)`.
   * The envelope crosses as a value, not a pre-serialized JSON string: the old
   * shape paid `to_string` in Rust plus `JSON.parse` in main for every event.
   */
  setEventEmitter(
    sink: (event: string, payload: unknown) => void,
  ): void {
    this.getAddon().setEventEmitter((err, envelope) => {
      if (err) {
        console.error('[NativeBridge] event emitter error:', err);
        return;
      }
      sink(envelope.event, envelope.payload);
    });
  }
}

export const nativeBridge = new NativeBridge();
