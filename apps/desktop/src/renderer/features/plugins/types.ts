import type {
  PluginCommandInfo as GeneratedPluginCommandInfo,
  PluginInfo as GeneratedPluginInfo,
  PluginLeafInfo as GeneratedPluginLeafInfo,
  PluginStatus as GeneratedPluginStatus,
  PluginViewInfo as GeneratedPluginViewInfo,
} from "@workspace/platform";

export type PluginStatus = GeneratedPluginStatus;
export type PluginViewInfo = GeneratedPluginViewInfo;
export type PluginCommandInfo = GeneratedPluginCommandInfo;
export type PluginInfo = GeneratedPluginInfo;
export type PluginLeafInfo = GeneratedPluginLeafInfo;

export interface PluginEventMessage {
  pluginId: string;
  name: string;
  payload: string;
}

export interface PluginCommandRegistration {
  pluginId: string;
  commandId: string;
  title: string;
  icon: string;
}

export interface PluginViewRegistration {
  pluginId: string;
  viewId: string;
  title: string;
  icon: string;
}

export interface PluginLeafRegistration {
  pluginId: string;
  leafType: string;
  name: string;
  extensions: string[];
  icon: string;
  /** Bundled web UI dir — iframe renderer when present, JSON host otherwise. */
  uiDir?: string | null;
}

export interface PluginRibbonRegistration {
  pluginId: string;
  icon: string;
  tooltip: string;
  commandId: string;
}

export interface PluginStatusBarRegistration {
  pluginId: string;
  text: string;
  tooltip: string;
}

export interface PluginNoticePayload {
  message: string;
  timeoutMs?: number;
}

export interface PluginModalPayload {
  title: string;
  body: string;
}

/** A single-line input prompt from `ui::prompt` (WIT 0.2.0). Resolved via
 * the `plugin_ui_prompt_result` command when the user confirms/cancels. */
export interface PluginPromptPayload {
  id: number;
  title: string;
  placeholder?: string | null;
}

/** Main-pane leaf open request from `ui::open-leaf` (WIT 0.2.0). */
export interface PluginOpenLeafPayload {
  leafType: string;
}

export interface PluginEditorExtensionRegistration {
  pluginId: string;
  specKind: string;
  jsonPayload: string;
}
