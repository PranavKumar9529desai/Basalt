/**
 * GENERATED FILE — do not edit.
 *
 * Source of truth: `crates/basalt-types/src/asset_format.rs`.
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

export interface AssetFormatEntry {
  readonly kind: AssetKind;
  readonly mime: string;
  readonly surface: AssetSurface;
}

/** Every recognised extension, keyed by bare lowercase extension. */
export const ASSET_FORMATS: Readonly<Record<string, AssetFormatEntry>> = {
  "3gp": { kind: "video", mime: "video/3gpp", surface: "system" },
  aac: { kind: "audio", mime: "audio/aac", surface: "in-app" },
  aif: { kind: "audio", mime: "audio/aiff", surface: "system" },
  aiff: { kind: "audio", mime: "audio/aiff", surface: "system" },
  avi: { kind: "video", mime: "video/x-msvideo", surface: "system" },
  avif: { kind: "image", mime: "image/avif", surface: "in-app" },
  bmp: { kind: "image", mime: "image/bmp", surface: "in-app" },
  csv: { kind: "document", mime: "text/csv", surface: "system" },
  doc: { kind: "document", mime: "application/msword", surface: "system" },
  docx: {
    kind: "document",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    surface: "system",
  },
  flac: { kind: "audio", mime: "audio/flac", surface: "in-app" },
  flv: { kind: "video", mime: "video/x-flv", surface: "system" },
  gif: { kind: "image", mime: "image/gif", surface: "in-app" },
  heic: { kind: "image", mime: "image/heic", surface: "system" },
  heif: { kind: "image", mime: "image/heif", surface: "system" },
  html: { kind: "document", mime: "text/html", surface: "in-app" },
  ico: { kind: "image", mime: "image/x-icon", surface: "in-app" },
  jfif: { kind: "image", mime: "image/jpeg", surface: "in-app" },
  jpeg: { kind: "image", mime: "image/jpeg", surface: "in-app" },
  jpg: { kind: "image", mime: "image/jpeg", surface: "in-app" },
  jxl: { kind: "image", mime: "image/jxl", surface: "system" },
  m4a: { kind: "audio", mime: "audio/mp4", surface: "in-app" },
  m4v: { kind: "video", mime: "video/x-m4v", surface: "in-app" },
  mkv: { kind: "video", mime: "video/x-matroska", surface: "in-app" },
  mov: { kind: "video", mime: "video/quicktime", surface: "in-app" },
  mp3: { kind: "audio", mime: "audio/mpeg", surface: "in-app" },
  mp4: { kind: "video", mime: "video/mp4", surface: "in-app" },
  mpeg: { kind: "video", mime: "video/mpeg", surface: "system" },
  mpg: { kind: "video", mime: "video/mpeg", surface: "system" },
  odp: {
    kind: "document",
    mime: "application/vnd.oasis.opendocument.presentation",
    surface: "system",
  },
  ods: {
    kind: "document",
    mime: "application/vnd.oasis.opendocument.spreadsheet",
    surface: "system",
  },
  odt: {
    kind: "document",
    mime: "application/vnd.oasis.opendocument.text",
    surface: "system",
  },
  oga: { kind: "audio", mime: "audio/ogg", surface: "in-app" },
  ogg: { kind: "audio", mime: "audio/ogg", surface: "in-app" },
  ogv: { kind: "video", mime: "video/ogg", surface: "system" },
  opus: { kind: "audio", mime: "audio/ogg", surface: "in-app" },
  pdf: { kind: "pdf", mime: "application/pdf", surface: "in-app" },
  png: { kind: "image", mime: "image/png", surface: "in-app" },
  ppt: {
    kind: "document",
    mime: "application/vnd.ms-powerpoint",
    surface: "system",
  },
  pptx: {
    kind: "document",
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    surface: "system",
  },
  rtf: { kind: "document", mime: "application/rtf", surface: "system" },
  svg: { kind: "image", mime: "image/svg+xml", surface: "in-app" },
  tif: { kind: "image", mime: "image/tiff", surface: "system" },
  tiff: { kind: "image", mime: "image/tiff", surface: "system" },
  txt: { kind: "document", mime: "text/plain", surface: "system" },
  wav: { kind: "audio", mime: "audio/wav", surface: "in-app" },
  webm: { kind: "video", mime: "video/webm", surface: "in-app" },
  webp: { kind: "image", mime: "image/webp", surface: "in-app" },
  wma: { kind: "audio", mime: "audio/x-ms-wma", surface: "system" },
  wmv: { kind: "video", mime: "video/x-ms-wmv", surface: "system" },
  xls: {
    kind: "document",
    mime: "application/vnd.ms-excel",
    surface: "system",
  },
  xlsx: {
    kind: "document",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    surface: "system",
  },
};

/** MIME used when an extension is not in the table. */
export const UNKNOWN_MIME = "application/octet-stream";

/** Extensions rendered by an in-app view, dot-prefixed, in table order. */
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
