/**
 * @workspace/platform — the only transport AI features may use to reach the
 * desktop host.
 *
 * Direction of dependency: **apps import packages**, never the reverse. This
 * module therefore knows nothing about the app: no `apps/` imports, no desktop
 * framework SDK. It speaks to the preload's `window.basalt` bridge and degrades
 * to browser APIs when no host is present (tests, web preview).
 *
 * Capability groups:
 * - `invoke` / `listen` — domain commands and push events (Rust core).
 * - `openUrl` / `openPath` — OS shell escape hatches.
 * - `clipboard` — text, HTML and image read/write.
 * - `getCurrentWindow` — window chrome (caption buttons, focus).
 */
import type { SearchContentArgs } from "./generated/types/SearchContentArgs";
import type { SearchFilesArgs } from "./generated/types/SearchFilesArgs";
import type { SuggestArgs } from "./generated/types/SuggestArgs";
import type { Suggestion } from "./generated/types/Suggestion";
import type { PathArgs } from "./generated/types/PathArgs";
import type { PrefixArgs } from "./generated/types/PrefixArgs";
import type { LineArgs } from "./generated/types/LineArgs";
import type { ToggleTaskArgs } from "./generated/types/ToggleTaskArgs";
import type { TagRenameArgs } from "./generated/types/TagRenameArgs";
import type { TagDeleteArgs } from "./generated/types/TagDeleteArgs";
import type { TransportEndpoint } from "./generated/endpoints";
import {
  emitIpcTiming,
  hasIpcTimingListener,
  setIpcTimingListener,
  type PlatformIpcTiming,
} from "./ipcTiming";

export type UnlistenFn = () => void;
export { setIpcTimingListener, type PlatformIpcTiming };

/** Wire type of one `suggest` row (generated from the Rust struct). */
export type { Suggestion };
export type { ToggleTaskArgs } from "./generated/types/ToggleTaskArgs";

export interface PlatformBridge {
  readonly runtime: "electron" | "web";
  invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  listen<T = unknown>(
    event: string,
    handler: (payload: T) => void,
  ): Promise<UnlistenFn>;
}

declare global {
  interface Window {
    basalt?: {
      invoke<T = unknown>(
        cmd: string,
        args?: Record<string, unknown>,
      ): Promise<T>;
      listen<T = unknown>(
        event: string,
        handler: (payload: unknown) => void,
      ): () => void;
      platform?: string;
      isWordMisspelled?: (word: string) => boolean;
      getWordSuggestions?: (word: string) => string[];
    };
  }
}

class ElectronBridge implements PlatformBridge {
  readonly runtime = "electron" as const;

  async invoke<T = unknown>(
    cmd: string,
    args?: Record<string, unknown>,
  ): Promise<T> {
    const bridge = window.basalt;
    if (!bridge)
      throw new Error(`[Platform] host bridge unavailable for '${cmd}'`);
    return bridge.invoke<T>(cmd, args);
  }

  async listen<T = unknown>(
    event: string,
    handler: (payload: T) => void,
  ): Promise<UnlistenFn> {
    const bridge = window.basalt;
    if (!bridge)
      throw new Error(`[Platform] host bridge unavailable for '${event}'`);
    return bridge.listen(event, handler as (payload: unknown) => void);
  }
}

class WebBridge implements PlatformBridge {
  readonly runtime = "web" as const;

  async invoke<T = unknown>(cmd: string): Promise<T> {
    throw new Error(`[Platform] no host bridge; cannot invoke '${cmd}'`);
  }

  async listen<T = unknown>(
    _event: string,
    _handler: (payload: T) => void,
  ): Promise<UnlistenFn> {
    return () => {};
  }
}

const bridge: PlatformBridge =
  typeof window !== "undefined" && window.basalt
    ? new ElectronBridge()
    : new WebBridge();

export function getPlatform(): PlatformBridge {
  return bridge;
}

// Typed argument overloads generated from `commands/args.rs` (ts-rs). The
// catch-all below keeps host commands and untyped endpoints working.
export function invoke<T = unknown>(
  cmd: "search_content",
  args: SearchContentArgs,
): Promise<T>;
export function invoke<T = unknown>(
  cmd: "search_files",
  args: SearchFilesArgs,
): Promise<T>;
export function invoke<T = unknown>(
  cmd: "suggest",
  args: SuggestArgs,
): Promise<T>;
export function invoke<T = unknown>(
  cmd: "get_backlinks",
  args: PathArgs,
): Promise<T>;
export function invoke<T = unknown>(
  cmd: "get_unlinked_mentions",
  args: PathArgs,
): Promise<T>;
export function invoke<T = unknown>(
  cmd: "autocomplete_tags",
  args: PrefixArgs,
): Promise<T>;
export function invoke<T = unknown>(
  cmd: "get_task_line",
  args: LineArgs,
): Promise<T>;
export function invoke<T = unknown>(
  cmd: "toggle_task",
  args: ToggleTaskArgs,
): Promise<T>;
export function invoke<T = unknown>(
  cmd: "tag_rename",
  args: TagRenameArgs,
): Promise<T>;
export function invoke<T = unknown>(
  cmd: "tag_delete",
  args: TagDeleteArgs,
): Promise<T>;
export function invoke<T = unknown>(
  cmd: TransportEndpoint,
  args?: Record<string, unknown>,
): Promise<T>;
/** Invoke a domain or host command. The union is generated from the Rust
 *  endpoint manifest and the host adapter, so a typo is a `tsc` error. */
export function invoke<T = unknown>(
  cmd: TransportEndpoint,
  args?: Record<string, unknown>,
): Promise<T> {
  if (!hasIpcTimingListener()) {
    return bridge.invoke<T>(cmd, args);
  }
  const dispatchMs = performance.now();
  return bridge.invoke<T>(cmd, args).then((result) => {
    emitIpcTiming(cmd, dispatchMs);
    return result;
  });
}

/**
 * The one transport for the unified suggester (quick switcher, `[[…]]`
 * completion, canvas pickers). Callers pick their ranking mode and result cap.
 */
export function suggestFiles({
  query,
  mode,
  limit,
}: {
  query: string;
  mode: "open" | "link";
  limit: number;
}): Promise<Suggestion[]> {
  return invoke<Suggestion[]>("suggest", { query, mode, limit });
}

/** One image the paste plan references, before materialization. */
export interface PasteAsset {
  url: string;
  alt?: string | null;
}

/** One materialized asset: a vault path when the bytes were written, or a
 *  warning when an eligible asset could not be saved. */
export interface MaterializedPasteAsset {
  url: string;
  path?: string;
  warning?: string;
}

/**
 * Turn a paste's asset plan into vault files.
 *
 * Inline `data:image/*` payloads decode locally (never the network);
 * allowlisted `https:` hosts fetch through the guarded media path; everything
 * else keeps its URL untouched. Call this AFTER the Markdown landed — a slow
 * fetch must never hold the paste open.
 */
export interface PasteArtifact {
  extension: "svg" | "html";
  content: string;
}

/**
 * Write a pasted SVG/widget document into the vault through the host's save
 * pipeline and return the embed target.
 */
export function materializePasteArtifact(
  notePath: string | null,
  artifact: PasteArtifact,
): Promise<{ path: string; name: string }> {
  return bridge.invoke("materialize_paste_artifact", {
    notePath,
    extension: artifact.extension,
    content: artifact.content,
  });
}

export function materializePasteAssets(
  notePath: string | null | undefined,
  assets: PasteAsset[],
): Promise<MaterializedPasteAsset[]> {
  return invoke<MaterializedPasteAsset[]>("materialize_paste_assets", {
    notePath: notePath ?? null,
    assets,
  });
}

/**
 * Fetch a binary snapshot over the core port.
 * Resolves with a view into the received buffer: no copy and no main-process
 * hop. Use this for snapshots (tree, graph); use `invoke` for control calls.
 */
export { coreBulk } from "./corePort";

/** Subscribe to a host event. The handler receives the payload, not an envelope. */
export function listen<T = unknown>(
  event: string,
  handler: (payload: T) => void,
): Promise<UnlistenFn> {
  return bridge.listen<T>(event, handler);
}

/**
 * Convert a vault-relative or absolute path into a URL the renderer can load.
 * Backed by the privileged `asset://` protocol registered in the host.
 *
 * Standard custom schemes require an authority, so the file path goes in the
 * pathname after the `localhost` sentinel (the host handler strips it). Encode
 * per segment: encoding the whole path puts it in the authority slot, where
 * Chromium rejects the URL outright, and spaces/`#`/`?` otherwise corrupt it.
 * `:` is kept literal so Windows drive letters stay readable.
 */
export function convertFileSrc(filePath: string, protocol = "asset"): string {
  const encoded = filePath
    .split("/")
    .map((segment) => encodeURIComponent(segment).replace(/%3A/gi, ":"))
    .join("/");
  return `${protocol}://localhost/${encoded}`;
}

export async function openUrl(url: string): Promise<void> {
  if (bridge.runtime === "electron") {
    await bridge.invoke("host_open_url", { url });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export async function openPath(path: string): Promise<void> {
  if (bridge.runtime === "electron") {
    await bridge.invoke("host_open_path", { path });
    return;
  }
  window.open(`file://${path}`, "_blank", "noopener,noreferrer");
}

/**
 * Ask the host for a `widget://` URL for one vault-relative `.html` asset.
 *
 * The URL is opaque: it names nothing the renderer can reconstruct, and the
 * host refuses a non-`.html` path, a symlink, an oversize file or an inactive
 * vault by returning `null`. There is deliberately no `asset://` fallback —
 * that origin is privileged and unsandboxed (ADR-104).
 */
export async function mintWidget(relativePath: string): Promise<string | null> {
  if (bridge.runtime !== "electron") return null;
  try {
    return await bridge.invoke<string | null>("host_widget_mint", {
      path: relativePath,
    });
  } catch {
    return null;
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** RGBA pixels plus dimensions, normalised by the host's clipboard. */
export interface ClipboardImage {
  data: Uint8Array;
  width: number;
  height: number;
}

/** Every text flavour of the OS clipboard, as one paste sees it. */
export interface ClipboardPayload {
  /** Rich HTML, or `null` when the source offered none. */
  html: string | null;
  plain: string;
  /** Page URL a browser copy came from, when the OS recorded one. */
  sourceUrl: string | null;
  /** Raw format names the OS clipboard carried. */
  formats: string[];
  /** The HTML flavour exceeded the host's 8 MiB cap and was dropped. */
  truncated: boolean;
}

export const clipboard = {
  /**
   * One read of every text flavour, for the paste normalizer.
   *
   * Rejects when the host call itself fails, so the caller can fall back to
   * {@link clipboard.readText} instead of mistaking a broken bridge for an
   * empty clipboard.
   */
  async readPayload(): Promise<ClipboardPayload> {
    if (bridge.runtime === "electron") {
      return bridge.invoke<ClipboardPayload>("host_clipboard_read_payload");
    }
    const payload: ClipboardPayload = {
      html: null,
      plain: "",
      sourceUrl: null,
      formats: [],
      truncated: false,
    };
    try {
      const items = await navigator.clipboard.read();
      payload.formats = [...new Set(items.flatMap((item) => item.types))];
      const plainItem = items.find((item) => item.types.includes("text/plain"));
      if (plainItem)
        payload.plain = await (await plainItem.getType("text/plain")).text();
      const htmlItem = items.find((item) => item.types.includes("text/html"));
      if (htmlItem)
        payload.html = await (await htmlItem.getType("text/html")).text();
    } catch {
      // Permission denied: no flavours is a valid answer on the web path.
    }
    return payload;
  },

  async readText(): Promise<string> {
    if (bridge.runtime === "electron") {
      try {
        return await bridge.invoke<string>("host_clipboard_read_text");
      } catch {
        // Image-only clipboard: no text is a valid answer, never an error path
        // that would surface a native permission prompt.
        return "";
      }
    }
    try {
      return await navigator.clipboard.readText();
    } catch {
      return "";
    }
  },

  async writeText(text: string): Promise<void> {
    if (bridge.runtime === "electron") {
      await bridge.invoke("host_clipboard_write_text", { text });
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Permission denied; best-effort.
    }
  },

  async writeHtml(html: string, fallbackText: string): Promise<void> {
    if (bridge.runtime === "electron") {
      await bridge.invoke("host_clipboard_write_html", {
        html,
        fallback: fallbackText,
      });
      return;
    }
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([fallbackText], { type: "text/plain" }),
        }),
      ]);
    } catch {
      await this.writeText(fallbackText);
    }
  },

  async readImage(): Promise<ClipboardImage | null> {
    if (bridge.runtime === "electron") {
      const raw = await bridge.invoke<{
        rgba: string;
        width: number;
        height: number;
      } | null>("host_clipboard_read_image");
      if (!raw) return null;
      return {
        data: fromBase64(raw.rgba),
        width: raw.width,
        height: raw.height,
      };
    }
    try {
      const items = await navigator.clipboard.read();
      const item = items[0];
      const mime = [
        "image/png",
        "image/jpeg",
        "image/gif",
        "image/tiff",
        "image/bmp",
      ].find((t) => item.types.includes(t));
      if (!mime) return null;
      const bitmap = await createImageBitmap(await item.getType(mime));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0);
      const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
      return {
        data: new Uint8Array(
          pixels.buffer,
          pixels.byteOffset,
          pixels.byteLength,
        ),
        width: bitmap.width,
        height: bitmap.height,
      };
    } catch {
      return null;
    }
  },

  async writeImage(data: Uint8Array | ArrayBuffer): Promise<void> {
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (bridge.runtime === "electron") {
      await bridge.invoke("host_clipboard_write_image", {
        data: toBase64(bytes),
      });
    }
  },
};

export interface PlatformWindow {
  show(): Promise<void>;
  setFocus(): Promise<void>;
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;
  isMaximized(): Promise<boolean>;
  /** Window resize (maximize/restore included). Renderer-side, no IPC. */
  onResized(handler: () => void): Promise<UnlistenFn>;
}

/** Window chrome for the single workspace window. */
export function getCurrentWindow(): PlatformWindow {
  const action = (name: string) =>
    bridge.invoke("host_window", { action: name }).then(() => undefined);

  return {
    show: () => action("show"),
    setFocus: () => action("set_focus"),
    minimize: () => action("minimize"),
    toggleMaximize: () => action("toggle_maximize"),
    close: () => action("close"),
    isMaximized: () =>
      bridge.invoke<boolean>("host_window", { action: "is_maximized" }),
    onResized: (handler) => {
      window.addEventListener("resize", handler);
      return Promise.resolve(() =>
        window.removeEventListener("resize", handler),
      );
    },
  };
}

export interface SpellcheckLanguagesInfo {
  available: string[];
  active: string[];
  platform: string;
}

export const spellcheck = {
  platform(): string {
    return window.basalt?.platform ?? "web";
  },
  isWordMisspelled(word: string): boolean {
    if (!word) return false;
    return window.basalt?.isWordMisspelled?.(word) ?? false;
  },
  getWordSuggestions(word: string): string[] {
    if (!word) return [];
    return window.basalt?.getWordSuggestions?.(word) ?? [];
  },
  async addWord(word: string): Promise<boolean> {
    if (bridge.runtime !== "electron" || !word.trim()) return false;
    return bridge.invoke<boolean>("host_spellcheck_add_word", { word });
  },
  async getLanguages(): Promise<SpellcheckLanguagesInfo> {
    if (bridge.runtime !== "electron") {
      return { available: [], active: [], platform: "web" };
    }
    return bridge.invoke<SpellcheckLanguagesInfo>(
      "host_spellcheck_get_languages",
    );
  },
  async setLanguages(languages: string[]): Promise<string[]> {
    if (bridge.runtime !== "electron") return [];
    return bridge.invoke<string[]>("host_spellcheck_set_languages", {
      languages,
    });
  },
};

export type { VaultChange } from "./generated/types/VaultChange";
export type { VaultChangeBatch } from "./generated/types/VaultChangeBatch";
export type { VaultChangeKind } from "./generated/types/VaultChangeKind";
export type { VaultChangeOrigin } from "./generated/types/VaultChangeOrigin";
