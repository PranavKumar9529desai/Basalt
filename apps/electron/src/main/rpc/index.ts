import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { handleHostCommand, isHostCommand } from './hostAdapter';
import { nativeBridge } from './nativeBridge';

const BINARY_COMMANDS: Record<string, true> = {
  get_graph: true,
  get_vault_tree: true,
};

export function setupRpcRouter(getMainWindow: () => BrowserWindow | null): void {
  // 1. Primary Unified RPC Channel
  ipcMain.handle(
    'basalt:rpc',
    async (_event: IpcMainInvokeEvent, { cmd, args }: { cmd: string; args?: unknown }) => {
      const window = getMainWindow();

      // A. Host operations (dialogs, window chrome, shell opener)
      if (isHostCommand(cmd)) {
        return handleHostCommand(cmd, args, window);
      }

      // B. Binary payloads (Graph WebGL snapshot, flat tree)
      if (BINARY_COMMANDS[cmd]) {
        const raw = await nativeBridge.invokeBinary(cmd, args);
        // Slice to extract underlying ArrayBuffer for V8/WebGL transfer
        return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
      }

      // C. Domain commands (Rust Core)
      return nativeBridge.invoke(cmd, args);
    },
  );

  // 2. Direct Legacy Command Fallbacks (so any direct ipcRenderer.invoke(command, args) works seamlessly)
  const legacyCommands = [
    'boot',
    'get_vault_tree',
    'get_graph',
    'open_vault',
    'set_vault',
    'reindex_vault',
    'open_note',
    'save_note',
    'read_file',
    'write_file',
    'delete_file',
    'delete_paths',
    'search_content',
    'search_files',
    'get_tag_counts',
    'get_setting',
    'set_setting',
    'save_workspace_snapshot',
    'load_bookmarks',
    'save_bookmarks',
    'open_canvas',
    'save_canvas',
    'read_drawing',
    'save_drawing',
    'read_kanban',
    'save_kanban',
    'read_calendar',
    'save_calendar',
    'open_vault_dialog',
    'open_path',
    'dev_console',
    'flush_and_close',
    'trim_memory',
    'init_app',
    'plugin:window|show',
    'plugin:window|set_focus',
    'plugin:window|is_maximized',
    'plugin:window|maximize',
    'plugin:window|unmaximize',
    'plugin:window|minimize',
    'plugin:window|close',
    'plugin:event|listen',
    'plugin:event|unlisten',
    'plugin:opener|open_path',
    'plugin:opener|open_url',
    'list_plugins',
    'plan_obsidian_import',
    'get_tti_marks',
    'get_nav_marks',
    'get_clock_anchor',
    'write_dev_report',
    'calendar_activity',
    'get_assets',
    'get_asset_audit',
  ];

  for (const cmd of legacyCommands) {
    ipcMain.handle(cmd, async (_event: IpcMainInvokeEvent, args?: unknown) => {
      const window = getMainWindow();
      if (isHostCommand(cmd)) {
        return handleHostCommand(cmd, args, window);
      }
      if (BINARY_COMMANDS[cmd]) {
        const raw = await nativeBridge.invokeBinary(cmd, args);
        return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
      }
      return nativeBridge.invoke(cmd, args);
    });
  }
}
