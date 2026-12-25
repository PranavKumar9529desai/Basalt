// Editor types — kept minimal; only what external consumers need.
import type {
  ViewServices,
  ViewTabInfo,
} from "@workspace/app-api";
import type {
  EditorSettings,
  RemoteImageSaveOutcome,
  TaskRowActionFn,
} from "@workspace/editor";

export type { BacklinkEntry, LinkSuggestion, SaveStatus } from "../vault/types";
export type { ViewTabInfo };

export interface EditorViewServices extends ViewServices {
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
}
