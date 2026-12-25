const IMAGE_EXT_RE = /\.(png|jpe?g|gif|svg|webp|bmp|tiff?)$/i;
const AUDIO_EXT_RE = /\.(mp3|wav|ogg|oga|m4a|aac|flac|opus)$/i;

/** Broad media classification for node sizing — FileNode renders audio and
 *  images at content-appropriate dimensions. */
export function classifyFileType(path: string): "image" | "audio" | "file" {
  if (IMAGE_EXT_RE.test(path)) return "image";
  if (AUDIO_EXT_RE.test(path)) return "audio";
  return "file";
}
