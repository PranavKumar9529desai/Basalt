import { app } from 'electron';
import path from 'node:path';
import fs from 'node:fs';

interface BasaltNativeAddon {
  initApp(): string;
  trimMemory(): void;
  invoke(command: string, payload: unknown): Promise<unknown>;
  invokeBinary(command: string, payload: unknown): Promise<Buffer>;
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

  trimMemory(): void {
    this.getAddon().trimMemory();
  }
}

export const nativeBridge = new NativeBridge();
