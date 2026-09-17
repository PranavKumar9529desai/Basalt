/** Runtime status of a plugin (mirrors Rust `PluginStatus` serde). */
export type PluginStatus =
  | { kind: "disabled" }
  | { kind: "loaded" }
  | { kind: "failed"; reason: string };

/** Snapshot of a plugin's identity + lifecycle status (mirrors Rust `PluginInfo`). */
export interface PluginInfo {
  id: string;
  name: string;
  version: string;
  capabilities: string[];
  status: PluginStatus;
  /** Absolute path to the plugin directory. */
  dir: string;
  /** Command ids this plugin registered at init. */
  commands: string[];
}
