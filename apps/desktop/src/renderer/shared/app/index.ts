export type { App } from "./App";
export { createApp, type CreateAppOptions } from "./createApp";
export { CommandService, type ResolvedCommand } from "./CommandService";
export { EventBus } from "./EventBus";
export {
  createEventIngress,
  type EventIngress,
  type EventIngressDeps,
  type EventIngressSnapshot,
} from "./eventIngress";
export { MetadataClient, type MetadataClientOptions } from "./MetadataClient";
export { PluginHostClient } from "./PluginHostClient";
export { SettingsClient } from "./SettingsClient";
export { createPlatformTransport, type CoreTransport } from "./transport";
export type {
  AppEventHandler,
  AppEventMap,
  AppEventTopic,
  BootStagePayload,
  CommandDefinition,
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
  ViewDefaultLocation,
  ViewDescriptor,
  ViewDescriptorInput,
} from "./types";
export {
  VaultClient,
  type RenameNoteResult,
  type RenamePathResult,
  type VaultIndexingProgress,
  type VaultSessionInfo,
} from "./VaultClient";
export { defaultNavigationFor, ViewRegistry } from "./ViewRegistry";
