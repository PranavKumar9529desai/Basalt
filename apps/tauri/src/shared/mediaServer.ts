/**
 * Loopback media-server URLs for vault assets.
 *
 * Rust resolves each canonical VaultPath against the active vault root; the
 * frontend never constructs an absolute filesystem path for an embed.
 */

import { invoke } from "@tauri-apps/api/core";

let cachedUrl: string | null = null;
let fetchPromise: Promise<void> | null = null;

/** Fetch the media server base URL once (memoized), off the boot path. */
export function ensureMediaServerUrl(): Promise<void> {
  if (fetchPromise) return fetchPromise;
  fetchPromise = invoke<string>("media_server_url")
    .then((url) => {
      cachedUrl = url;
    })
    .catch((err) => {
      console.error("[mediaServer] media_server_url failed:", err);
      cachedUrl = null;
    });
  return fetchPromise;
}

/** Cached media server base URL, or null if not yet fetched / unavailable. */
function getMediaServerUrl(): string | null {
  return cachedUrl;
}

/** True on Linux for app-managed UI assets that still need `convertFileSrc`. */
export function isLinux(): boolean {
  return /Linux/i.test(navigator.userAgent);
}

/** Build a media URL for a vault-relative `path`. */
export function mediaUrlFor(path: string): string | null {
  const base = getMediaServerUrl();
  if (!base) return null;
  return `${base}/media?path=${encodeURIComponent(path)}`;
}


/** Memoized media URLs keyed by canonical vault-relative path. */
const mediaUrlCache = new Map<string, string>();

/** Memoized version of `mediaUrlFor` for hot paths. */
export function mediaUrlForMemo(path: string): string | null {
  const cached = mediaUrlCache.get(path);
  if (cached !== undefined) return cached;
  const url = mediaUrlFor(path);
  if (url) mediaUrlCache.set(path, url);
  return url;
}
