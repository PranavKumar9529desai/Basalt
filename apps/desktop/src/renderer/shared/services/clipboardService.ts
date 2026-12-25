/**
 * ClipboardService — platform-level clipboard abstraction (ADR-041 / ADR-0149).
 *
 * Transport lives in `@workspace/platform`; this service only maps the host's
 * image payload onto the shape the save boundary expects and routes dev paste
 * inspection through an optional callback (`HostDevBridge`).
 */
import {
  createClipboard,
  type ClipboardPayload,
  type EndpointTables,
} from "@workspace/platform";
import { getSharedEndpoints } from "../session/bootTransport";

/** Clipboard image contents — encoded bytes + MIME read from the OS clipboard. */
export type ReadImageResult = {
  kind: "encoded";
  mime: string;
  data: Uint8Array;
};

export interface ClipboardService {
  readText(): Promise<string>;
  writeText(text: string): Promise<void>;
  writeHtml(html: string, fallbackText: string): Promise<void>;
  readPayload(): Promise<ClipboardPayload>;
  readImage(): Promise<ReadImageResult | null>;
  writeImage(data: Uint8Array | ArrayBuffer): Promise<void>;
  copyImageFromUrl(url: string): Promise<boolean>;
  dispose?(): void;
}

export interface ClipboardServiceOptions {
  readonly getEndpoints?: () => EndpointTables;
  readonly onPayloadRead?: (payload: ClipboardPayload) => void;
}

class ClipboardServiceImpl implements ClipboardService {
  private readonly getEndpoints: () => EndpointTables;
  private onPayloadRead: ((payload: ClipboardPayload) => void) | undefined;
  private disposed = false;

  constructor(options: ClipboardServiceOptions = {}) {
    this.getEndpoints = options.getEndpoints ?? getSharedEndpoints;
    this.onPayloadRead = options.onPayloadRead;
  }

  private client() {
    return createClipboard(this.getEndpoints());
  }

  async readText(): Promise<string> {
    // Empty text stays empty instead of falling back to the permission-gated
    // browser clipboard API.
    return this.client().readText();
  }

  async writeText(text: string): Promise<void> {
    await this.client().writeText(text);
  }

  async writeHtml(html: string, fallbackText: string): Promise<void> {
    await this.client().writeHtml(html, fallbackText);
  }

  async readPayload(): Promise<ClipboardPayload> {
    const payload = await this.client().readPayload();
    if (!this.disposed) {
      this.onPayloadRead?.(payload);
    }
    return payload;
  }

  async readImage(): Promise<ReadImageResult | null> {
    const image = await this.client().readImage();
    if (!image) return null;
    return { kind: "encoded", mime: image.mime, data: image.data };
  }

  async writeImage(data: Uint8Array | ArrayBuffer): Promise<void> {
    await this.client().writeImage(data);
  }

  async copyImageFromUrl(url: string): Promise<boolean> {
    try {
      const res = await fetch(url);
      const buf = await res.arrayBuffer();
      await this.writeImage(buf);
      return true;
    } catch {
      return false;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.onPayloadRead = undefined;
  }
}

export function createClipboardService(
  options?: ClipboardServiceOptions,
): ClipboardService & { dispose(): void } {
  return new ClipboardServiceImpl(options);
}

/**
 * Legacy module singleton retained solely for unowned callers outside ticket
 * #623. Prefer `host.clipboard` / `createClipboardService()`.
 */
export const clipboardService: ClipboardService = createClipboardService({
  onPayloadRead: (payload) => {
    if (import.meta.env.DEV && typeof window !== "undefined") {
      (
        window as unknown as { __basaltLastPaste?: ClipboardPayload }
      ).__basaltLastPaste = payload;
    }
  },
});
