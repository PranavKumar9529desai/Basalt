import { BrowserWindow, clipboard, ClipboardItem, dialog, nativeImage, shell } from 'electron';

interface StoredClipboardImage {
  data: Buffer;
  width: number;
  height: number;
}

let imageRidCounter = 0;
const imageResources = new Map<number, StoredClipboardImage>();
export function isHostCommand(command: string): boolean {
  return (
    command === 'open_vault_dialog' ||
    command === 'open_path' ||
    command === 'open_url' ||
    command === 'open_in_system' ||
    command === 'flush_and_close' ||
    command.startsWith('plugin:window|') ||
    command.startsWith('plugin:opener|') ||
    command.startsWith('plugin:event|') ||
    command.startsWith('plugin:clipboard-manager|') ||
    command.startsWith('plugin:image|')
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

    case 'open_in_system': {
      const target = args.path as string;
      if (target) return shell.openPath(target);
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

    // Tauri Clipboard Compatibility (Electron W3C Async API)
    case 'plugin:clipboard-manager|read_text':
      return clipboard.readText();

    case 'plugin:clipboard-manager|write_text': {
      const text = (args.text as string) ?? '';
      await clipboard.write([new ClipboardItem({ 'text/plain': text })]);
      return;
    }

    case 'plugin:clipboard-manager|clear':
      clipboard.clear();
      return;

    case 'plugin:clipboard-manager|read_image': {
      try {
        const items = await clipboard.read();
        for (const item of items) {
          for (const type of item.types) {
            if (type.startsWith('image/')) {
              const blob = await item.getType(type);
              if ('arrayBuffer' in blob && typeof blob.arrayBuffer === 'function') {
                const arrayBuffer = await blob.arrayBuffer();
                const buf = Buffer.from(arrayBuffer);
                const nativeImg = nativeImage.createFromBuffer(buf);
                const size = nativeImg.getSize();
                const rid = ++imageRidCounter;
                imageResources.set(rid, {
                  data: nativeImg.toBitmap(),
                  width: size.width || 800,
                  height: size.height || 600,
                });
                return rid;
              }
            }
          }
        }
      } catch {
        // Empty or non-image clipboard
      }
      throw new Error('Clipboard does not contain an image');
    }

    case 'plugin:image|rgba': {
      const rawRid = args.rid;
      const rid = typeof rawRid === 'object' && rawRid !== null
        ? Number((rawRid as Record<string, unknown>).rid)
        : Number(rawRid);
      const img = imageResources.get(rid);
      if (!img) throw new Error(`Invalid image rid: ${rid}`);
      return Array.from(img.data);
    }

    case 'plugin:image|size': {
      const rawRid = args.rid;
      const rid = typeof rawRid === 'object' && rawRid !== null
        ? Number((rawRid as Record<string, unknown>).rid)
        : Number(rawRid);
      const img = imageResources.get(rid);
      if (!img) throw new Error(`Invalid image rid: ${rid}`);
      return { width: img.width, height: img.height };
    }
    default:
      return null;
  }
}
