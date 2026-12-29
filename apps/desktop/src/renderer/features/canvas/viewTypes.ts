import type { OpenNoteOptions, ViewLinkTarget } from "@workspace/app-api";
import type { PickerCandidate } from "@workspace/ui/components/file-picker";
import type { Point } from "./engine/geometry";
import type { Side } from "./types";

export interface CanvasNativeViewServices {
  readonly openNote?: (
    path: string,
    options?: OpenNoteOptions,
  ) => Promise<string | null>;
  readonly findLinkTarget?: (
    name: string,
    sourcePath?: string,
  ) => ViewLinkTarget | undefined;
  readonly revealFolder?: (relPath: string) => void;
  readonly resolveAsset?: (target: string, sourcePath?: string) => string | null;
  readonly readPreviewText?: (path: string) => Promise<string>;
  readonly showNotice?: (message: string, timeoutMs?: number) => void;
  readonly searchNotes?: (query: string) => Promise<PickerCandidate[]>;
  readonly listAssets?: (
    query: string,
    kind?: string,
  ) => Promise<PickerCandidate[]>;
}

export interface CanvasEdgeConnection {
  readonly sourceNodeId: string;
  readonly sourceSide: Side;
}

export interface CanvasPickerPlacement {
  readonly at?: Point;
  readonly connection?: CanvasEdgeConnection;
  readonly groupBackgroundId?: string;
}
