/** Runtime status of a plugin (mirrors Rust `PluginStatus` serde). */
export type PluginStatus =
  | { kind: "disabled" }
  | { kind: "loaded" }
  | { kind: "failed"; reason: string };

/** A dock view a plugin registered via `ui::register-view`. */
export interface PluginViewInfo {
  viewId: string;
  title: string;
  icon: string;
}

/** A palette command a plugin registered (mirrors Rust `PluginCommandInfo`).
 * `icon` is a Tabler name; empty = text-only row. */
export interface PluginCommandInfo {
  commandId: string;
  title: string;
  icon: string;
}

/** Snapshot of a plugin's identity + lifecycle status (mirrors Rust `PluginInfo`). */
export interface PluginInfo {
  id: string;
  name: string;
  version: string;
  capabilities: string[];
  status: PluginStatus;
  /** Absolute path to the plugin directory. */
  dir: string;
  /** Commands this plugin registered at init. */
  commands: PluginCommandInfo[];
  /** Dock views this plugin registered at init. */
  views: PluginViewInfo[];
  /** Custom workspace leaves this plugin registered at init (ADR-049). */
  leaves: PluginLeafInfo[];
}

/** A custom workspace leaf a plugin registered via `ui::register-leaf` (ADR-049). */
export interface PluginLeafInfo {
  leafType: string;
  name: string;
  extensions: string[];
  icon: string;
  /** Bundled web UI dir (`<plugin_dir>/ui`) — iframe renderer when present. */
  uiDir?: string | null;
}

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
