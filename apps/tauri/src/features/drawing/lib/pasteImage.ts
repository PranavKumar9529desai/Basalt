import type { PastedImageData } from "@workspace/views";

/**
 * Drawing-canvas image-paste fallback (Ctrl+V / paste menu into Excalidraw).
 *
 * Excalidraw only calls its `onPaste` prop after its own clipboard paths
 * found no image in the event. On WebKitGTK the paste `dataTransfer`
 * frequently omits images entirely (WebKit bug 218519), so nothing would be
 * inserted. When that happens we probe the OS clipboard through the
 * workbench's reader (which also falls back to the Tauri clipboard plugin,
 * yielding RGBA + dimensions) and re-inject the image as a *synthetic paste*
 * into Excalidraw's own document-level paste handler — the exact mechanism
 * Excalidraw's `createPasteEvent` helper exposes — so its proven insert
 * pipeline (centering, dimension init, selection, undo) runs unchanged.
 */

/** Structural shape of Excalidraw's assembled `ClipboardData` — kept local so
 *  this module stays free of @excalidraw internals. */
interface ExcalidrawPasteData {
  elements?: readonly unknown[];
  files?: Record<string, unknown> | null;
  text?: string;
  spreadsheet?: unknown;
}

const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/tiff": "tif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/x-icon": "ico",
};

function imageExtension(mime: string): string {
  return IMAGE_EXTENSIONS[mime] ?? "png";
}

/** True when the underlying ClipboardEvent already carries an image in its
 *  dataTransfer — Excalidraw handles that case itself (early-returns from its
 *  image branch before `onPaste` on capable platforms), so we must let its
 *  flow proceed untouched. This is defensive: `onPaste` firing at all usually
 *  implies the event carried no image. */
export function hasNativePasteImage(event: ClipboardEvent | null): boolean {
  const dataTransfer = event?.clipboardData;
  if (!dataTransfer) return false;
  for (const file of Array.from(dataTransfer.files ?? [])) {
    if (file.type.startsWith("image/")) return true;
  }
  for (const item of Array.from(dataTransfer.items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) return true;
  }
  return false;
}

/** True when Excalidraw already assembled real paste content (elements,
 *  embedded files, text, spreadsheet data). Never hijack those pastes — a
 *  text paste must still become a text element. */
export function hasPasteContent(
  data: ExcalidrawPasteData | null | undefined,
): boolean {
  if (!data) return false;
  if (data.elements && data.elements.length > 0) return true;
  if (data.files && Object.keys(data.files).length > 0) return true;
  if (data.text) return true;
  if (data.spreadsheet) return true;
  return false;
}

/** Turn a clipboard read into a File Excalidraw's paste handler accepts.
 *  Encoded bytes pass through with their MIME; planar RGBA pixels are
 *  re-encoded to PNG via a canvas (Decision B — done feature-locally). */
export async function buildImageFile(read: PastedImageData): Promise<File> {
  if (read.kind === "encoded") {
    return new File(
      [read.data as unknown as BlobPart],
      `pasted-image.${imageExtension(read.mime)}`,
      {
        type: read.mime,
      },
    );
  }
  return await encodeRgbaToPngFile(read.data, read.width, read.height);
}

async function encodeRgbaToPngFile(
  rgba: Uint8Array,
  width: number,
  height: number,
): Promise<File> {
  const canvas = document.createElement("canvas");
  const pixelCount = width * height;
  if (rgba.length < pixelCount * 4) {
    throw new Error("Clipboard RGBA buffer is shorter than its dimensions");
  }
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error(
      "Canvas 2D context unavailable — cannot encode pasted image",
    );
  }
  const imageData = context.createImageData(width, height);
  imageData.data.set(rgba);
  context.putImageData(imageData, 0, 0);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Canvas PNG encode failed"))),
      "image/png",
    );
  });
  return new File([blob], "pasted-image.png", { type: "image/png" });
}

/** Re-inject a File as a synthetic `paste` ClipboardEvent on `document` — the
 *  listener Excalidraw binds there in edit mode. Its `pasteFromClipboard`
 *  reads `event.clipboardData.files[0]`, hits the image branch, and inserts
 *  exactly as a real paste would. */
export function dispatchSyntheticImagePaste(file: File): void {
  if (typeof document === "undefined") return;
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(file);
  document.dispatchEvent(
    new ClipboardEvent("paste", { clipboardData: dataTransfer }),
  );
}

export interface DrawingPasteOptions {
  /** The raw ClipboardEvent Excalidraw forwards to `onPaste` (may itself be a
   *  synthetic event built from Excalidraw's async clipboard read). */
  event: ClipboardEvent | null;
  /** Excalidraw's assembled `ClipboardData` (elements/files/text/…). */
  pasteData: ExcalidrawPasteData | null | undefined;
  /** Workbench OS-clipboard reader, injected by the shell. */
  readPasteImage?: () => Promise<PastedImageData | null>;
}

/** Excalidraw `onPaste` handler for the drawing canvas:
 *  - has native image or real paste content → `true` (Excalidraw proceeds);
 *  - no usable image on the event → probe the OS clipboard; on success,
 *    re-inject via synthetic paste and return `false` (Excalidraw's own
 *    already-empty clipboard flow is suppressed); otherwise `true`. */
export async function handleDrawingPaste({
  event,
  pasteData,
  readPasteImage,
}: DrawingPasteOptions): Promise<boolean> {
  if (hasNativePasteImage(event)) return true;
  if (hasPasteContent(pasteData)) return true;
  if (!readPasteImage) return true;
  const read = await readPasteImage();
  if (!read) return true;
  const file = await buildImageFile(read);
  dispatchSyntheticImagePaste(file);
  return false;
}
