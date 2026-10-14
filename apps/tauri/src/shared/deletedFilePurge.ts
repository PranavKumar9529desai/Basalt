import { invoke } from "@tauri-apps/api/core";

const RETENTION_SECONDS = 7 * 24 * 60 * 60;

function purgeExpiredDeletedFiles(): void {
  invoke<number>("purge_expired_deleted_files", {
    maxAgeSecs: RETENTION_SECONDS,
  }).catch((error) => {
    console.error("[deletedFilePurge] Failed to purge expired files:", error);
  });
}

export function startDeletedFilePurgeScheduler(): () => void {
  const initialPurgeTimer = setTimeout(purgeExpiredDeletedFiles, 60_000);
  const purgeTimer = setInterval(purgeExpiredDeletedFiles, 3_600_000);
  return () => {
    clearTimeout(initialPurgeTimer);
    clearInterval(purgeTimer);
  };
}
