import { invoke } from "@tauri-apps/api/core";
import { editorControllerRegistry } from "../features/editor";

import type { FileRecoveryMeta } from "../features/vault/types";
export type { FileRecoveryMeta };

export interface FileRecoveryPort {
  saveSnapshot(path: string, content: string, reason?: string): Promise<number>;
  listSnapshots(path: string): Promise<FileRecoveryMeta[]>;
  getSnapshot(path: string, timestamp: number): Promise<string | null>;
  listAllPaths(): Promise<string[]>;
  purgeExpired(maxAgeSecs?: number): Promise<number>;
}

export const fileRecoveryService: FileRecoveryPort = {
  async saveSnapshot(
    path: string,
    content: string,
    reason = "autosave",
  ): Promise<number> {
    return invoke<number>("save_file_recovery_snapshot", {
      path,
      content,
      reason,
    });
  },

  async listSnapshots(path: string): Promise<FileRecoveryMeta[]> {
    return invoke<FileRecoveryMeta[]>("list_file_recovery_snapshots", { path });
  },

  async getSnapshot(path: string, timestamp: number): Promise<string | null> {
    return invoke<string | null>("get_file_recovery_snapshot", {
      path,
      timestamp,
    });
  },

  async listAllPaths(): Promise<string[]> {
    return invoke<string[]>("list_all_file_recovery_paths");
  },

  async purgeExpired(maxAgeSecs?: number): Promise<number> {
    return invoke<number>("purge_expired_file_recovery_snapshots", {
      maxAgeSecs,
    });
  },
};

const lastSnapshots = new Map<string, { timestamp: number; text: string }>();

/**
 * Check active dirty tabs across all editor controllers and take snapshots.
 */
export async function tickFileRecoverySnapshots(): Promise<void> {
  editorControllerRegistry.forEach((controller) => {
    const dirtyIds = controller.getDirtyIds();
    for (const tabId of dirtyIds) {
      const tabPath = controller.getTabPath(tabId);
      if (!tabPath) continue;

      const content = controller.getTabDocText(tabId);
      if (content === null || content === undefined) continue;

      const previous = lastSnapshots.get(tabPath);
      if (previous && previous.text === content) continue;

      fileRecoveryService
        .saveSnapshot(tabPath, content, "autosave")
        .then((ts) => {
          lastSnapshots.set(tabPath, { timestamp: ts, text: content });
        })
        .catch((err) => {
          console.error(
            `[fileRecoveryService] Failed to snapshot ${tabPath}:`,
            err,
          );
        });
    }
  });
}

/**
 * Starts the automated file recovery background ticker:
 * - 60s ticker for dirty open notes.
 * - 60s post-boot delay, then every 1 hour, purge snapshots older than keepDays (default 7 days).
 */
export function startFileRecoveryScheduler(options?: {
  intervalMs?: number;
  keepDays?: number;
}): () => void {
  const intervalMs = options?.intervalMs ?? 60_000;
  const keepDays = options?.keepDays ?? 7;
  const ttlSecs = keepDays * 86_400;

  const snapshotTimer = setInterval(() => {
    tickFileRecoverySnapshots().catch(() => {});
  }, intervalMs);

  const initialPurgeTimer = setTimeout(() => {
    fileRecoveryService.purgeExpired(ttlSecs).catch((err) => {
      console.error("[fileRecoveryService] initial purge failed:", err);
    });
  }, 60_000);

  const purgeTimer = setInterval(() => {
    fileRecoveryService.purgeExpired(ttlSecs).catch((err) => {
      console.error("[fileRecoveryService] hourly purge failed:", err);
    });
  }, 3_600_000);

  return () => {
    clearInterval(snapshotTimer);
    clearTimeout(initialPurgeTimer);
    clearInterval(purgeTimer);
  };
}
