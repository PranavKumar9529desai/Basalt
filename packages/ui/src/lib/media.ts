/**
 * Media classification for file extensions (frontend parity with the embed
 * pipeline). The single authoritative copy — the editor's embed widgets and
 * every shell-side asset resolver import this rather than re-implementing.
 */

/** Classify an extension (lowercased, no dot) into a media kind. */
export function classifyMediaExtension(
  ext: string,
): "image" | "audio" | "video" | "pdf" | "other" {
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico"].includes(ext))
    return "image";
  if (["mp4", "mov", "avi", "webm", "mkv", "m4v"].includes(ext)) return "video";
  if (["mp3", "wav", "flac", "ogg", "aac", "m4a", "opus"].includes(ext))
    return "audio";
  if (ext === "pdf") return "pdf";
  return "other";
}
