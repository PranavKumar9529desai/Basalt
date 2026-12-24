import type {
  EditorSettings,
  RemoteImageSaveOutcome,
  TaskRowActionFn,
} from "@workspace/editor";
import type { ViewServices as AppApiViewServices } from "@workspace/app-api";
import type { ResolvedViewDescriptor } from "./descriptor";

export type {
  CreateNoteFromQueryOptions,
  FileChangeBatch,
  FileChangeItem,
  OpenNoteOptions,
  PasteMediaFetchMode,
  PastePolicy,
  PathMove,
  ViewLinkTarget,
} from "@workspace/app-api";

export { normalizePasteMediaFetch } from "@workspace/app-api";

export interface ViewServices
  extends Omit<AppApiViewServices, "views"> {
  materializeRemoteImage?: (
    url: string,
    alt: string,
    notePath: string | null,
  ) => Promise<RemoteImageSaveOutcome>;
  getEditorSettings?: () => EditorSettings;
  onEditorSettingsChanged?: (
    cb: (settings: EditorSettings) => void,
  ) => () => void;
  onToggleTask?: TaskRowActionFn;
  onEditTask?: TaskRowActionFn;
  views?: {
    get(
      type: string,
    ): Pick<ResolvedViewDescriptor, "glyph" | "preview"> | undefined;
    viewTypeForPath(path: string): string | null;
  };
}
