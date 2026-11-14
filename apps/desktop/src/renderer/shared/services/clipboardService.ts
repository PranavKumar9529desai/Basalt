/**
 * ClipboardService — platform-level clipboard abstraction.
 *
 * Modeled after VS Code's IClipboardService: OS clipboard read/write (system
 * clipboard, survives restart) plus image read/write. Transport lives in
 * `@workspace/platform`; this module only maps the host's image payload onto
 * the shape the save boundary expects (ADR-041).
 */

import { clipboard, type ClipboardPayload } from "@workspace/platform";

/** Clipboard image contents. The host yields raw RGBA pixels plus dimensions,
 *  which must be re-encoded to PNG before saving (ADR-041). The `encoded`
 *  variant exists for callers that surface bytes straight from Chromium. */
type ReadImageResult =
  | { kind: "encoded"; mime: string; data: Uint8Array }
  | { kind: "rgba"; data: Uint8Array; width: number; height: number };

/** The paste flavours the host read, captured for the dev agent tooling. */
async function osReadPayload(): Promise<ClipboardPayload> {
  const payload = await clipboard.readPayload();
  if (import.meta.env.DEV) {
    (
      window as unknown as { __basaltLastPaste?: ClipboardPayload }
    ).__basaltLastPaste = payload;
  }
  return payload;
}

async function osReadText(): Promise<string> {
  // Never rejects: an image-only clipboard has no text, and a rejection would
  // surface as a native permission prompt on the web path.
  return clipboard.readText();
}

async function osWriteText(text: string): Promise<void> {
  await clipboard.writeText(text);
}

async function osWriteHtml(html: string, fallback: string): Promise<void> {
  await clipboard.writeHtml(html, fallback);
}

async function osReadImage(): Promise<ReadImageResult | null> {
  const image = await clipboard.readImage();
  if (!image) return null;
  return { kind: "rgba", data: image.data, width: image.width, height: image.height };
}

async function osWriteImage(data: Uint8Array | ArrayBuffer): Promise<void> {
  await clipboard.writeImage(data);
}

// Service interface.

export interface ClipboardService {
  readText(): Promise<string>;
  writeText(text: string): Promise<void>;
  writeHtml(html: string, fallbackText: string): Promise<void>;
  readPayload(): Promise<ClipboardPayload>;
  readImage(): Promise<ReadImageResult | null>;
  writeImage(data: Uint8Array | ArrayBuffer): Promise<void>;
  copyImageFromUrl(url: string): Promise<boolean>;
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

  async readPayload(): Promise<ClipboardPayload> {
    return osReadPayload();
  }

  async readImage(): Promise<ReadImageResult | null> {
    return osReadImage();
  }

  async writeImage(data: Uint8Array | ArrayBuffer): Promise<void> {
    await osWriteImage(data);
  }

  async copyImageFromUrl(url: string): Promise<boolean> {
    try {
      const res = await fetch(url);
      const buf = await res.arrayBuffer();
      await osWriteImage(buf);
      return true;
    } catch {
      return false;
    }
  }
}

/** Singleton — module-level export, same pattern as `commandService`. */
export const clipboardService: ClipboardService = new ClipboardServiceImpl();
