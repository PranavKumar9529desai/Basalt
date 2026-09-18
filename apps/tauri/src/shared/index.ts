import "./benchmarks/registrations";

import "./commands/editorCommands";
import "./commands/tableCommands";
import "./commands/devBenchmarks";
import "./commands/workspaceCommands"; // side-effect: tabs/pane/editor/graph/kanban commands

export { AppProvider, useAppContext, useWorkspaceActions } from "./AppProvider";
export { CommunityPluginProvider } from "./CommunityPluginProvider";
export type { AppContextValue } from "./AppProvider";
export { useLeafServices } from "./useLeafServices";
export { useShellCommands } from "./useShellCommands";
export { LeafHeader } from "./LeafHeader";
export { ensureMediaServerUrl, isLinux, mediaUrlFor } from "./mediaServer";
export { useWorkspace } from "./useWorkspace";
export { openDailyNoteAt, useCalendar } from "./useCalendar";
export {
  resolveActiveController,
  resolveActiveTab,
  startEditorContextSync,
} from "./activeEditor";
export { useGestures } from "./gestures";
export { usePluginBridge } from "./usePluginBridge";
export { pluginEventBus, PluginEventBus } from "./pluginEventBus";
export { clipboardService, CLIPBOARD_KEYS } from "./clipboardService";
export type { ClipboardService } from "./clipboardService";
