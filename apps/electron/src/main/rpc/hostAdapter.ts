import { BrowserWindow, dialog, shell } from 'electron';

export function isHostCommand(command: string): boolean {
  return (
    command === 'open_vault_dialog' ||
    command === 'open_path' ||
    command === 'open_url' ||
    command === 'flush_and_close' ||
    command.startsWith('plugin:window|') ||
    command.startsWith('plugin:opener|') ||
    command.startsWith('plugin:event|')
  );
}

export async function handleHostCommand(
  command: string,
  payload: unknown,
  window: BrowserWindow | null,
): Promise<unknown> {
  const args = (payload as Record<string, unknown>) ?? {};

  switch (command) {
    case 'open_vault_dialog': {
      if (!window) return null;
      const res = await dialog.showOpenDialog(window, {
        title: (args.title as string) ?? 'Choose your Basalt vault folder',
        properties: ['openDirectory', 'createDirectory'],
      });
      return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
    }

    case 'open_path':
    case 'plugin:opener|open_path': {
      const target = args.path as string;
      if (target) return shell.openPath(target);
      return;
    }

    case 'open_url':
    case 'plugin:opener|open_url': {
      const url = args.url as string;
      if (url) return shell.openExternal(url);
      return;
    }

    case 'flush_and_close': {
      window?.close();
      return;
    }

    // Tauri Window Compatibility
    case 'plugin:window|show':
      window?.show();
      return;
    case 'plugin:window|set_focus':
      window?.focus();
      return;
    case 'plugin:window|is_maximized':
      return window?.isMaximized() ?? false;
    case 'plugin:window|maximize':
      window?.maximize();
      return;
    case 'plugin:window|unmaximize':
      window?.unmaximize();
      return;
    case 'plugin:window|minimize':
      window?.minimize();
      return;
    case 'plugin:window|close':
      window?.close();
      return;

    // Tauri Event Compatibility
    case 'plugin:event|listen':
      return 1;
    case 'plugin:event|unlisten':
      return;

    default:
      return null;
  }
}
