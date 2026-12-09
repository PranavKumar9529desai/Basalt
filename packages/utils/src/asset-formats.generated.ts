/**
 * GENERATED FILE — do not edit.
 *
 * Source of truth: `crates/basalt-types/src/asset_format.rs` (the vault format table).
 * Regenerate: `cargo run -p basalt-types --bin gen-asset-formats`
 * Verify in CI: `bun run check:asset-formats`
 */

export type AssetKind =
  | "image"
  | "audio"
  | "video"
  | "pdf"
  | "document"
  | "other";

export type AssetSurface = "in-app" | "system";

export type LeafExtensionKind =
  | "markdown"
  | "canvas"
  | "drawing"
  | "kanban"
  | "calendar"
  | "bases";

/** A leaf kind that owns file extensions (`bases` has no `DocumentKind`). */
export type ExtensionLeafKind = LeafExtensionKind;

export interface VaultCapabilities {
  readonly inGraph: boolean;
  readonly inSwitcher: boolean;
  readonly inLinkSuggest: boolean;
  readonly inFulltext: boolean;
}

export interface AssetFormatEntry {
  readonly kind: AssetKind;
  readonly mime: string;
  readonly surface: AssetSurface;
  readonly leafKind: LeafExtensionKind | null;
  readonly capabilities: VaultCapabilities;
}

/** Every recognised single extension, keyed by bare lowercase extension. */
export const ASSET_FORMATS: Readonly<Record<string, AssetFormatEntry>> = {
  "3gp": {
    kind: "video",
    mime: "video/3gpp",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  aac: {
    kind: "audio",
    mime: "audio/aac",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  aif: {
    kind: "audio",
    mime: "audio/aiff",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  aiff: {
    kind: "audio",
    mime: "audio/aiff",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  avi: {
    kind: "video",
    mime: "video/x-msvideo",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  avif: {
    kind: "image",
    mime: "image/avif",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  base: {
    kind: "document",
    mime: "text/yaml",
    surface: "in-app",
    leafKind: "bases",
    capabilities: {
      inGraph: false,
      inSwitcher: true,
      inLinkSuggest: true,
      inFulltext: false,
    },
  },
  bmp: {
    kind: "image",
    mime: "image/bmp",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  canvas: {
    kind: "document",
    mime: "application/json",
    surface: "in-app",
    leafKind: "canvas",
    capabilities: {
      inGraph: true,
      inSwitcher: true,
      inLinkSuggest: true,
      inFulltext: true,
    },
  },
  csv: {
    kind: "document",
    mime: "text/csv",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  doc: {
    kind: "document",
    mime: "application/msword",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  docx: {
    kind: "document",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: true,
      inLinkSuggest: false,
      inFulltext: true,
    },
  },
  excalidraw: {
    kind: "document",
    mime: "application/json",
    surface: "in-app",
    leafKind: "drawing",
    capabilities: {
      inGraph: true,
      inSwitcher: true,
      inLinkSuggest: true,
      inFulltext: true,
    },
  },
  flac: {
    kind: "audio",
    mime: "audio/flac",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  flv: {
    kind: "video",
    mime: "video/x-flv",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  gif: {
    kind: "image",
    mime: "image/gif",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  heic: {
    kind: "image",
    mime: "image/heic",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  heif: {
    kind: "image",
    mime: "image/heif",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  html: {
    kind: "document",
    mime: "text/html",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  ico: {
    kind: "image",
    mime: "image/x-icon",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  jfif: {
    kind: "image",
    mime: "image/jpeg",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  jpeg: {
    kind: "image",
    mime: "image/jpeg",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  jpg: {
    kind: "image",
    mime: "image/jpeg",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  jxl: {
    kind: "image",
    mime: "image/jxl",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  kanban: {
    kind: "document",
    mime: "application/json",
    surface: "in-app",
    leafKind: "kanban",
    capabilities: {
      inGraph: true,
      inSwitcher: true,
      inLinkSuggest: true,
      inFulltext: true,
    },
  },
  m4a: {
    kind: "audio",
    mime: "audio/mp4",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  m4v: {
    kind: "video",
    mime: "video/x-m4v",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  markdown: {
    kind: "document",
    mime: "text/markdown",
    surface: "in-app",
    leafKind: "markdown",
    capabilities: {
      inGraph: true,
      inSwitcher: true,
      inLinkSuggest: true,
      inFulltext: true,
    },
  },
  md: {
    kind: "document",
    mime: "text/markdown",
    surface: "in-app",
    leafKind: "markdown",
    capabilities: {
      inGraph: true,
      inSwitcher: true,
      inLinkSuggest: true,
      inFulltext: true,
    },
  },
  mkv: {
    kind: "video",
    mime: "video/x-matroska",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  mov: {
    kind: "video",
    mime: "video/quicktime",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  mp3: {
    kind: "audio",
    mime: "audio/mpeg",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  mp4: {
    kind: "video",
    mime: "video/mp4",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  mpeg: {
    kind: "video",
    mime: "video/mpeg",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  mpg: {
    kind: "video",
    mime: "video/mpeg",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  odp: {
    kind: "document",
    mime: "application/vnd.oasis.opendocument.presentation",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  ods: {
    kind: "document",
    mime: "application/vnd.oasis.opendocument.spreadsheet",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  odt: {
    kind: "document",
    mime: "application/vnd.oasis.opendocument.text",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: true,
      inLinkSuggest: false,
      inFulltext: true,
    },
  },
  oga: {
    kind: "audio",
    mime: "audio/ogg",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  ogg: {
    kind: "audio",
    mime: "audio/ogg",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  ogv: {
    kind: "video",
    mime: "video/ogg",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  opus: {
    kind: "audio",
    mime: "audio/ogg",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  pdf: {
    kind: "pdf",
    mime: "application/pdf",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: true,
      inLinkSuggest: false,
      inFulltext: true,
    },
  },
  png: {
    kind: "image",
    mime: "image/png",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  ppt: {
    kind: "document",
    mime: "application/vnd.ms-powerpoint",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  pptx: {
    kind: "document",
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: true,
      inLinkSuggest: false,
      inFulltext: true,
    },
  },
  rtf: {
    kind: "document",
    mime: "application/rtf",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  svg: {
    kind: "image",
    mime: "image/svg+xml",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  tif: {
    kind: "image",
    mime: "image/tiff",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  tiff: {
    kind: "image",
    mime: "image/tiff",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  txt: {
    kind: "document",
    mime: "text/plain",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  wav: {
    kind: "audio",
    mime: "audio/wav",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  webm: {
    kind: "video",
    mime: "video/webm",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  webp: {
    kind: "image",
    mime: "image/webp",
    surface: "in-app",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  wma: {
    kind: "audio",
    mime: "audio/x-ms-wma",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  wmv: {
    kind: "video",
    mime: "video/x-ms-wmv",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  xls: {
    kind: "document",
    mime: "application/vnd.ms-excel",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: false,
      inLinkSuggest: false,
      inFulltext: false,
    },
  },
  xlsx: {
    kind: "document",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    surface: "system",
    leafKind: null,
    capabilities: {
      inGraph: false,
      inSwitcher: true,
      inLinkSuggest: false,
      inFulltext: true,
    },
  },
};

export interface CompoundFormatEntry {
  readonly suffix: string;
  readonly kind: AssetKind;
  readonly mime: string;
  readonly surface: AssetSurface;
  readonly leafKind: LeafExtensionKind;
  readonly capabilities: VaultCapabilities;
}

/** Compound leaf suffixes, longest-first so `.excalidraw.md` wins over `.md`. */
export const VAULT_COMPOUND_FORMATS: readonly CompoundFormatEntry[] = [
  {
    suffix: ".excalidraw.md",
    kind: "document",
    mime: "text/markdown",
    surface: "in-app",
    leafKind: "drawing",
    capabilities: {
      inGraph: true,
      inSwitcher: true,
      inLinkSuggest: true,
      inFulltext: true,
    },
  },
  {
    suffix: ".calendar.md",
    kind: "document",
    mime: "text/markdown",
    surface: "in-app",
    leafKind: "calendar",
    capabilities: {
      inGraph: true,
      inSwitcher: true,
      inLinkSuggest: true,
      inFulltext: true,
    },
  },
  {
    suffix: ".drawing.md",
    kind: "document",
    mime: "text/markdown",
    surface: "in-app",
    leafKind: "drawing",
    capabilities: {
      inGraph: true,
      inSwitcher: true,
      inLinkSuggest: true,
      inFulltext: true,
    },
  },
  {
    suffix: ".kanban.md",
    kind: "document",
    mime: "text/markdown",
    surface: "in-app",
    leafKind: "kanban",
    capabilities: {
      inGraph: true,
      inSwitcher: true,
      inLinkSuggest: true,
      inFulltext: true,
    },
  },
];

/** MIME used when an extension is not in the table. */
export const UNKNOWN_MIME = "application/octet-stream";

/** In-app asset extensions (no leaf owns them), dot-prefixed, in table order. */
export const IN_APP_ASSET_EXTENSIONS: readonly string[] = [
  ".aac",
  ".avif",
  ".bmp",
  ".flac",
  ".gif",
  ".html",
  ".ico",
  ".jfif",
  ".jpeg",
  ".jpg",
  ".m4a",
  ".m4v",
  ".mkv",
  ".mov",
  ".mp3",
  ".mp4",
  ".oga",
  ".ogg",
  ".opus",
  ".pdf",
  ".png",
  ".svg",
  ".wav",
  ".webm",
  ".webp",
];

/**
 * The extension → leaf-kind contract, generated from the vault format table.
 * Order is longest-first where a kind has compound extensions: consumers that
 * match greedily must prefer `.excalidraw.md` over `.excalidraw`.
 */
export const LEAF_EXTENSIONS = {
  markdown: [".md", ".markdown"],
  canvas: [".canvas"],
  drawing: [".excalidraw.md", ".drawing.md", ".excalidraw"],
  kanban: [".kanban.md", ".kanban"],
  calendar: [".calendar.md"],
  bases: [".base"],
} as const;

/** Every leaf suffix, longest-first (compounds before singles). */
export const LEAF_SUFFIXES: readonly string[] = [
  ".excalidraw.md",
  ".calendar.md",
  ".drawing.md",
  ".kanban.md",
  ".excalidraw",
  ".markdown",
  ".canvas",
  ".kanban",
  ".base",
  ".md",
];

/** Suffixes whose format row is in-graph, longest-first (compounds first). */
export const IN_GRAPH_SUFFIXES: readonly string[] = [
  ".excalidraw.md",
  ".calendar.md",
  ".drawing.md",
  ".kanban.md",
  ".excalidraw",
  ".markdown",
  ".canvas",
  ".kanban",
  ".md",
];

/** Office/OpenDocument extensions (non-leaf document rows, full-text only). */
export const OFFICE_DOC_EXTENSIONS: readonly string[] = [
  "docx",
  "odt",
  "pptx",
  "xlsx",
];
