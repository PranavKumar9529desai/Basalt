/**
 * ClipboardService — platform-level clipboard abstraction.
 *
 * Modeled after VS Code's IClipboardService: OS clipboard read/write
 * (system clipboard, survives restart) plus image read/write via the
 * native plugin.
 */

let _pluginReady = false;
type ClipboardPlugin = typeof import("@tauri-apps/plugin-clipboard-manager");

async function importPlugin(): Promise<ClipboardPlugin | null> {
  if (_pluginReady) return await import("@tauri-apps/plugin-clipboard-manager");
  try {
    const mod = await import("@tauri-apps/plugin-clipboard-manager");
    _pluginReady = true;
    return mod;
  } catch {
    return null;
  }
}

async function osReadText(): Promise<string> {
  const plugin = await importPlugin();
  if (plugin) {
    try {
      return await plugin.readText();
    } catch {
      // Image-only clipboard (e.g. an OS screenshot) has no selectable text
      // and the plugin rejects. That's not an error, and it is NOT a reason to
      // fall back to `navigator.clipboard.readText()`: Chromium gates async
      // clipboard reads behind `clipboard-read` and CEF shows the native
      // "allow clipboard" bubble inside the app window. NEVER reject from a
      // clipboard read.
      return "";
    }
  }
  // Browser-only fallback (plugin module unavailable).
  try {
    return await navigator.clipboard.readText();
  } catch {
    return "";
  }
}

async function osWriteText(text: string): Promise<void> {
  const plugin = await importPlugin();
  if (plugin) {
    await plugin.writeText(text);
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Permission denied; best-effort.
  }
}

async function osWriteHtml(html: string, fallback: string): Promise<void> {
  const plugin = await importPlugin();
  if (plugin) {
    await plugin.writeHtml(html, fallback);
    return;
  }
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([fallback], { type: "text/plain" }),
      }),
    ]);
  } catch {
    await osWriteText(fallback);
  }
}

/** Clipboard image contents. The web path yields real encoded bytes (PNG/
 *  JPEG/… + their MIME); the Tauri plugin path yields raw RGBA pixels plus
 *  dimensions, which must be re-encoded to PNG before saving (ADR-041). */
export type ReadImageResult =
  | { kind: "encoded"; mime: string; data: Uint8Array }
  | { kind: "rgba"; data: Uint8Array; width: number; height: number };

async function osReadImage(): Promise<ReadImageResult | null> {
  // Primary: Tauri native clipboard plugin. It normalizes to raw RGBA pixels
  // on every platform (v2.0.2+); the dimensions + RGBA are passed to
  // `save_attachment`, which encodes a real PNG at the save boundary.
  // `navigator.clipboard.read()` must never be the first attempt: Chromium
  // gates async clipboard reads behind `clipboard-read`, so CEF pops the
  // "allow clipboard" bubble inside the app window.
  const plugin = await importPlugin();
  if (plugin) {
    try {
      const img = await plugin.readImage();
      const [data, size] = await Promise.all([img.rgba(), img.size()]);
      return { kind: "rgba", data, width: size.width, height: size.height };
    } catch {
      // Text-only clipboard: the plugin rejects. Not a reason to prompt.
      return null;
    }
  }
  // Browser-only fallback (plugin module unavailable): encoded bytes straight
  // from Chromium (PNG/JPEG/GIF/BMP/TIFF).
  try {
    const items = await navigator.clipboard.read();
    const item = items[0];
    const supportedTypes = [
      "image/png",
      "image/jpeg",
      "image/gif",
      "image/tiff",
      "image/bmp",
    ];
    const mime = supportedTypes.find((t) => item.types.includes(t));
    if (mime) {
      const blob = await item.getType(mime);
      return {
        kind: "encoded",
        mime,
        data: new Uint8Array(await blob.arrayBuffer()),
      };
    }
  } catch {
    // Unavailable.
  }
  return null;
}

async function osWriteImage(data: Uint8Array | ArrayBuffer): Promise<void> {
  const plugin = await importPlugin();
  if (plugin) {
    await plugin.writeImage(data);
    return;
  }
  // Web fallback — not commonly needed (canvas copy-image).
}

// Service interface.

export interface ClipboardService {
  readText(): Promise<string>;
  writeText(text: string): Promise<void>;
  writeHtml(html: string, fallbackText: string): Promise<void>;
  readImage(): Promise<ReadImageResult | null>;
  writeImage(data: Uint8Array | ArrayBuffer): Promise<void>;
}

// Implementation.

class ClipboardServiceImpl implements ClipboardService {
  async readText(): Promise<string> {
    return osReadText();
  }

  async writeText(text: string): Promise<void> {
    await osWriteText(text);
  }

  async writeHtml(html: string, fallbackText: string): Promise<void> {
    await osWriteHtml(html, fallbackText);
  }

  async readImage(): Promise<ReadImageResult | null> {
    return osReadImage();
  }

  async writeImage(data: Uint8Array | ArrayBuffer): Promise<void> {
    await osWriteImage(data);
  }
}

/** Singleton — module-level export, same pattern as `commandService`. */
export const clipboardService: ClipboardService = new ClipboardServiceImpl();
