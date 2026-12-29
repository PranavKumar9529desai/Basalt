import type {
  OpenNoteOptions,
  PastedImageData,
  ViewLinkTarget,
} from "@workspace/app-api";

export interface DrawingNativeViewServices {
  readonly openNote?: (
    path: string,
    options?: OpenNoteOptions,
  ) => Promise<string | null>;
  readonly findLinkTarget?: (
    name: string,
    sourcePath?: string,
  ) => ViewLinkTarget | undefined;
  readonly revealFolder?: (relPath: string) => void;
  readonly readPasteImage?: () => Promise<PastedImageData | null>;
  readonly showNotice?: (message: string, timeoutMs?: number) => void;
}
