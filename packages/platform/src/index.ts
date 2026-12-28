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
 * - `createEndpointTables(transport)` — generated typed endpoint methods
 *   (`queries` / `bulk` / `hostCommands`) bound to one transport; the hub
 *   owns the single set on `app.endpoints`.
 * - `listen` — push events (Rust core).
 * - `openUrl` / `openPath` — OS shell escape hatches.
 * - `createClipboard` — text, HTML and image read/write.
 * - `getCurrentWindow` — window chrome (caption buttons, focus).
 */
import {
  getPlatformBridge,
  type PlatformBridge,
  type UnlistenFn,
} from "./bridge";
import type { EndpointTables } from "./generated/host-commands";
import type { Suggestion } from "./generated/types/Suggestion";
import type { ClipboardPayload } from "./hostEndpoints";
import { expectSuccess, TransportCallError } from "./directTransport";
import type { PlatformIpcTiming } from "./ipcTiming";
export { toLinkSuggestion, toLinkSuggestions } from "./linkSuggestions";
export type { LinkSuggestionView } from "./linkSuggestions";

export type { PlatformBridge, UnlistenFn };
export type { PlatformIpcTiming };

/** Wire type of one `suggest` row (generated from the Rust struct). */
export type { Suggestion };
export type { BaseColumn } from "./generated/types/BaseColumn";
export type { BaseConfigPatch } from "./generated/types/BaseConfigPatch";
export type { BaseGroup } from "./generated/types/BaseGroup";
export type { BaseResult } from "./generated/types/BaseResult";
export type { BaseRow } from "./generated/types/BaseRow";
export type { BaseRowError } from "./generated/types/BaseRowError";
export type { ColumnKind } from "./generated/types/ColumnKind";
export type { PropertyDescriptor } from "./generated/types/PropertyDescriptor";
export type { SaveBaseResult } from "./generated/types/SaveBaseResult";
export type { TypedValue } from "./generated/types/TypedValue";
export type { TagRenamePlan } from "./generated/types/TagRenamePlan";
export type { ToggleTaskArgs } from "./generated/types/ToggleTaskArgs";
export type { TaskLineResult } from "./generated/types/TaskLineResult";
export type { WorkspaceSnapshot } from "./generated/types/WorkspaceSnapshot";
export type { BootResult } from "./generated/types/BootResult";
export type { CalendarEvent } from "./generated/types/CalendarEvent";
export type { CalendarModel } from "./generated/types/CalendarModel";
export type { BacklinkContext } from "./generated/types/BacklinkContext";
export type { BacklinkMention } from "./generated/types/BacklinkMention";
export type { OutgoingLink } from "./generated/types/OutgoingLink";
export type { OutgoingUnlinkedMatch } from "./generated/types/OutgoingUnlinkedMatch";
export type { TagCount } from "./generated/types/TagCount";
export type { TagRecord } from "./generated/types/TagRecord";
export type { TagHygiene } from "./generated/types/TagHygiene";
export type { AssetInfo } from "./generated/types/AssetInfo";
export type { MetadataBundleResult } from "./generated/types/MetadataBundleResult";
export type { CreateNoteResult } from "./generated/types/CreateNoteResult";
export type { SuccessResult } from "./generated/types/SuccessResult";

export function getPlatform(): PlatformBridge {
  return getPlatformBridge();
}

/**
 * The one transport for the unified suggester (quick switcher, `[[…]]`
 * completion, canvas pickers). Callers pick their ranking mode and result cap.
 */
export function suggestFiles(
  endpoints: EndpointTables,
  {
    query,
    mode,
    limit,
  }: {
    query: string;
    mode: "open" | "link";
    limit: number;
  },
): Promise<Suggestion[]> {
  return endpoints.queries.suggest({ query, mode, limit }).then(expectSuccess);
}

/** One image the paste plan references, before materialization. */
export interface PasteAsset {
  url: string;
  alt: string | null;
}

/** One materialized asset: a vault path when the bytes were written, or a
 *  warning when an eligible asset could not be saved. */
export interface MaterializedPasteAsset {
  url: string;
  path: string | null;
  warning: string | null;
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
  extension: string;
  content: string;
}

/**
 * Write a pasted SVG/widget document into the vault through the host's save
 * pipeline and return the embed target.
 */
export function materializePasteArtifact(
  endpoints: EndpointTables,
  notePath: string | null,
  artifact: PasteArtifact,
): Promise<{ path: string; name: string }> {
  return endpoints.queries
    .materialize_paste_artifact({
      note_path: notePath,
      extension: artifact.extension,
      content: artifact.content,
    })
    .then(expectSuccess);
}

export function materializePasteAssets(
  endpoints: EndpointTables,
  notePath: string | null | undefined,
  assets: PasteAsset[],
): Promise<MaterializedPasteAsset[]> {
  return endpoints.queries
    .materialize_paste_assets({
      note_path: notePath ?? null,
      assets: assets.map(({ url, alt }) => ({ url, alt: alt ?? null })),
    })
    .then(expectSuccess)
    .then((rows) =>
      rows.map((row) => ({
        url: row.url,
        path: row.path ?? null,
        warning: row.warning ?? null,
      })),
    );
}

export {
  createEndpointTables,
  type EndpointTables,
} from "./generated/host-commands";
export {
  binaryBodyEndpoints,
  bulkEndpoints,
  byteEndpoints,
  hostCommandEndpoints,
  queryEndpoints,
} from "./generated/endpoint-table";
export { ERROR_CODE_SET, ERROR_CODES } from "./generated/error-codes";
export type { RenameNoteResult } from "./generated/types/RenameNoteResult";
export type { RenamePathResult } from "./generated/types/RenamePathResult";
export {
  BYTE_COMMANDS,
  expectSuccess,
  TransportCallError,
} from "./directTransport";
export type {
  AppUpdateSnapshot,
  AppUpdateStatus,
  ClipboardPayload,
  HostEndpoints,
} from "./hostEndpoints";
export {
  createDirectTransport,
  DEFAULT_TIMEOUT_MS,
  type BinaryBodyResponse,
  type CodedTransportError,
  type DirectPortLike,
  type DirectTransport,
  type DirectTransportDeps,
  type ErrorCode,
  type HostAdapterLike,
  type RequestArgs,
  type SendOptions,
  type TransportErrorCode,
  type TransportLocalCode,
  type TransportOutcome,
} from "./directTransport";
export {
  createBrowserTransport,
  type BrowserTransportDeps,
} from "./browserTransport";

/**
 * Subscribe to a host event. The handler receives the payload, not an envelope.
 *
 * Generation adoption lives at the hub ingress (`eventIngress`), which
 * calls `transport.adoptGeneration` for the generation-carrying topics;
 * this raw subscription stays adoption-free so a stray listener cannot
 * move the transport fence.
 */
export function listen<T = unknown>(
  event: string,
  handler: (payload: T) => void,
): Promise<UnlistenFn> {
  return getPlatformBridge().listen<T>(event, handler);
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

export async function openUrl(
  endpoints: EndpointTables,
  url: string,
): Promise<void> {
  if (getPlatformBridge().runtime === "electron") {
    expectSuccess(await endpoints.hostCommands.host_open_url({ url }));
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export async function openPath(
  endpoints: EndpointTables,
  path: string,
): Promise<void> {
  if (getPlatformBridge().runtime === "electron") {
    expectSuccess(await endpoints.hostCommands.host_open_path({ path }));
    return;
  }
  window.open(`file://${path}`, "_blank", "noopener,noreferrer");
}

/** Move one or more vault-relative or absolute paths to the OS Trash. */
export function trashPaths(
  endpoints: EndpointTables,
  paths: string[],
): Promise<{ success: boolean }> {
  return endpoints.hostCommands.host_trash_paths({ paths }).then(expectSuccess);
}

/**
 * Ask the host for a `widget://` URL for one vault-relative `.html` asset.
 *
 * The URL is opaque: it names nothing the renderer can reconstruct, and the
 * host refuses a non-`.html` path, a symlink, an oversize file or an inactive
 * vault by returning `null`. There is deliberately no `asset://` fallback —
 * that origin is privileged and unsandboxed (ADR-104).
 */
export async function mintWidget(
  endpoints: EndpointTables,
  relativePath: string,
): Promise<string | null> {
  if (getPlatformBridge().runtime !== "electron") return null;
  return expectSuccess(
    await endpoints.hostCommands.host_widget_mint({ path: relativePath }),
  );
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

/** Encoded image bytes plus MIME type read from the OS clipboard. */
export interface ClipboardImage {
  data: Uint8Array;
  mime: string;
}

const IMAGE_MIME_EXTENSIONS: Readonly<Record<string, string>> = Object.freeze({
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/tiff": "tif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/x-icon": "ico",
  "image/svg+xml": "svg",
});

/** Map an image MIME type to a file extension, defaulting to `"png"`. */
export function imageExtensionForMime(mime: string): string {
  return IMAGE_MIME_EXTENSIONS[mime] ?? "png";
}

const PREFERRED_WEB_IMAGE_MIMES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
  "image/x-icon",
  "image/svg+xml",
] as const;

export function createClipboard(endpoints: EndpointTables) {
  const { hostCommands } = endpoints;
  return {
    /**
     * One read of every text flavour, for the paste normalizer.
     *
     * Rejects when the host call itself fails, so the caller can fall back to
     * `readText` instead of mistaking a broken bridge for an
     * empty clipboard.
     */
    async readPayload(): Promise<ClipboardPayload> {
      if (getPlatformBridge().runtime === "electron") {
        return expectSuccess(await hostCommands.host_clipboard_read_payload());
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
        const plainItem = items.find((item) =>
          item.types.includes("text/plain"),
        );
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
      if (getPlatformBridge().runtime === "electron") {
        return expectSuccess(await hostCommands.host_clipboard_read_text());
      }
      try {
        return await navigator.clipboard.readText();
      } catch {
        return "";
      }
    },

    async writeText(text: string): Promise<void> {
      if (getPlatformBridge().runtime === "electron") {
        expectSuccess(await hostCommands.host_clipboard_write_text({ text }));
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        // Permission denied; best-effort.
      }
    },

    async writeHtml(html: string, fallbackText: string): Promise<void> {
      if (getPlatformBridge().runtime === "electron") {
        expectSuccess(
          await hostCommands.host_clipboard_write_html({
            html,
            fallback: fallbackText,
          }),
        );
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
        await endpoints.hostCommands.host_clipboard_write_text({
          text: fallbackText,
        });
      }
    },

    async readImage(): Promise<ClipboardImage | null> {
      if (getPlatformBridge().runtime === "electron") {
        const raw = expectSuccess(
          await hostCommands.host_clipboard_read_image(),
        );
        if (!raw) return null;
        return {
          data: fromBase64(raw.data),
          mime: raw.mime,
        };
      }
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const mime =
            PREFERRED_WEB_IMAGE_MIMES.find((t) => item.types.includes(t)) ??
            item.types.find((t) => t.startsWith("image/"));
          if (!mime) continue;
          const blob = await item.getType(mime);
          const bytes = new Uint8Array(await blob.arrayBuffer());
          if (bytes.length === 0) continue;
          return {
            data: bytes,
            mime,
          };
        }
        return null;
      } catch {
        return null;
      }
    },

    async writeImage(data: Uint8Array | ArrayBuffer): Promise<void> {
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      if (getPlatformBridge().runtime === "electron") {
        expectSuccess(
          await hostCommands.host_clipboard_write_image({
            data: toBase64(bytes),
          }),
        );
      }
    },
  };
}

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
export function getCurrentWindow(endpoints: EndpointTables): PlatformWindow {
  const action = async (name: string): Promise<void> => {
    expectSuccess(await endpoints.hostCommands.host_window({ action: name }));
  };

  return {
    show: () => action("show"),
    setFocus: () => action("set_focus"),
    minimize: () => action("minimize"),
    toggleMaximize: () => action("toggle_maximize"),
    close: () => action("close"),
    isMaximized: async () => {
      const value = expectSuccess(
        await endpoints.hostCommands.host_window({ action: "is_maximized" }),
      );
      if (typeof value !== "boolean")
        throw new TransportCallError({
          code: "internal",
          endpoint: "host_window",
          message: "is_maximized did not return a boolean",
        });
      return value;
    },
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

export function createSpellcheck(endpoints: EndpointTables) {
  const { hostCommands } = endpoints;
  return {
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
      if (getPlatformBridge().runtime !== "electron" || !word.trim()) return false;
      return expectSuccess(
        await hostCommands.host_spellcheck_add_word({ word }),
      );
    },
    async getLanguages(): Promise<SpellcheckLanguagesInfo> {
      if (getPlatformBridge().runtime !== "electron") {
        return { available: [], active: [], platform: "web" };
      }
      return expectSuccess(await hostCommands.host_spellcheck_get_languages());
    },
    async setLanguages(languages: string[]): Promise<string[]> {
      if (getPlatformBridge().runtime !== "electron") return [];
      return expectSuccess(
        await hostCommands.host_spellcheck_set_languages({ languages }),
      );
    },
  };
}

export const appZoom = Object.freeze({
  setFactor(factor: number): void {
    window.basalt?.setZoomFactor?.(factor);
  },
  getFactor(): number {
    return window.basalt?.getZoomFactor?.() ?? 1;
  },
});

export type { PluginCommandInfo } from "./generated/types/PluginCommandInfo";
export type { PluginInfo } from "./generated/types/PluginInfo";
export type { PluginLeafInfo } from "./generated/types/PluginLeafInfo";
export type { PluginStatus } from "./generated/types/PluginStatus";
export type { PluginViewInfo } from "./generated/types/PluginViewInfo";
export type { VaultChange } from "./generated/types/VaultChange";
export type { VaultChangeBatch } from "./generated/types/VaultChangeBatch";
export type { VaultChangeKind } from "./generated/types/VaultChangeKind";
export type { VaultChangeOrigin } from "./generated/types/VaultChangeOrigin";
