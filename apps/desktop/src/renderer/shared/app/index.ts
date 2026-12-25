export type { App } from "./App";
export { createApp, type CreateAppOptions } from "./createApp";
export { EventBus } from "./EventBus";
export {
  NoticeService,
  type NoticeAction,
  type NoticeEntry,
  type NoticeScope,
  type NoticeSource,
  type ShowNoticeInput,
} from "./NoticeService";
export { GraphClient, createGraphClient } from "./GraphClient";
export {
  RecentsModel,
  DEFAULT_RECENT_QUOTAS,
  pruneRecentPaths,
  pushRecentPath,
} from "./recents";
export { createWorkspaceEventSink } from "./workspaceEvents";
export {
  createEventIngress,
  type EventIngress,
  type EventIngressDeps,
  type EventIngressSnapshot,
} from "./eventIngress";
export { PluginHostClient } from "./PluginHostClient";
export { SearchClient } from "./SearchClient";
export { SettingsClient } from "./SettingsClient";
export { TagRecordsClient } from "./TagRecordsClient";
export type { DirectTransport } from "@workspace/platform";
export type {
  AppEventHandler,
  AppEventMap,
  AppEventTopic,
  BootStagePayload,
  EditorControllerLike,
  EditorControllersLike,
  FocusTargetLike,
  IndexingCompletePayload,
  IndexingProgressPayload,
  LinkTargetResult,
  NoteOutline,
  SettingsChangedPayload,
  ThemeBundlePayload,
  VaultChangeBatchView,
  VaultResetPayload,
  VaultRevalidatedPayload,
  VaultRevisionPayload,
  WorkspaceActiveLeafPayload,
  WorkspaceLayoutChangeKind,
  WorkspaceTabsChangedPayload,
  ViewDescriptor,
  ViewDescriptorInput,
} from "./types";
export {
  VaultClient,
  type VaultIndexingProgress,
  type VaultSessionInfo,
} from "./VaultClient";
export type { RenameNoteResult, RenamePathResult } from "@workspace/platform";
export { defaultNavigationFor, ViewRegistry } from "./ViewRegistry";
