/**
 * Media classification for file extensions (frontend parity with the embed
 * pipeline). The single authoritative copy — the editor's embed widgets and
 * every shell-side asset resolver import this rather than re-implementing.
 */

/** One table: the classifier and the asset view's extension list both read it. */
export const MEDIA_EXTENSION_GROUPS = {
  image: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico"],
  audio: ["mp3", "wav", "flac", "ogg", "aac", "m4a", "opus"],
  video: ["mp4", "mov", "avi", "webm", "mkv", "m4v"],
  pdf: ["pdf"],
} as const;

type MediaGroup = keyof typeof MEDIA_EXTENSION_GROUPS;

/** Extensions the in-app asset leaf claims. PDF is deliberately excluded (v1). */
export const ASSET_VIEW_EXTENSIONS: string[] = [
  ...MEDIA_EXTENSION_GROUPS.image,
  ...MEDIA_EXTENSION_GROUPS.audio,
  ...MEDIA_EXTENSION_GROUPS.video,
].map((e) => `.${e}`);

/** Classify an extension (lowercased, no dot) into a media kind. */
export function classifyMediaExtension(ext: string): MediaGroup | "other" {
  for (const group of Object.keys(MEDIA_EXTENSION_GROUPS) as MediaGroup[]) {
    if ((MEDIA_EXTENSION_GROUPS[group] as readonly string[]).includes(ext)) {
      return group;
    }
  }
  return "other";
}
