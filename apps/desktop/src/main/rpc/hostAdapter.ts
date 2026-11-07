import { handleFlushAndClose } from '../lifecycle';
import { BrowserWindow, clipboard, ClipboardItem, dialog, nativeImage, shell } from 'electron';

/**
 * First-party host capabilities.
 *
 * These names are the contract with `@workspace/platform` — no framework SDK is
 * emulated here (ADR-091 §8.1/§8.3). Each entry is a single OS concern the
 * renderer cannot do itself: native dialogs, shell escapes, the OS clipboard and
 * window chrome.
 */
const HOST_COMMANDS: Record<string, true> = {
  host_open_url: true,
  host_open_path: true,
  host_clipboard_read_text: true,
  host_clipboard_write_text: true,
  host_clipboard_write_html: true,
  host_clipboard_read_image: true,
  host_clipboard_write_image: true,
  host_window: true,
  open_vault_dialog: true,
  open_in_system: true,
  flush_and_close: true,
};

export function isHostCommand(command: string): boolean {
  return HOST_COMMANDS[command] === true;
}

function toBase64(buffer: Buffer): string {
  return buffer.toString('base64');
}

function fromBase64(data: string): Buffer {
  return Buffer.from(data, 'base64');
}

export async function handleHostCommand(
  command: string,
  payload: unknown,
  window: BrowserWindow | null,
): Promise<unknown> {
  const args = (payload as Record<string, unknown>) ?? {};

  switch (command) {
    case 'host_open_url': {
      const url = args.url as string;
      if (url) await shell.openExternal(url);
      return;
    }

    case 'host_open_path': {
      const target = args.path as string;
      if (target) return shell.openPath(target);
      return;
    }

    case 'open_vault_dialog': {
      if (!window) return null;
      const res = await dialog.showOpenDialog(window, {
        title: (args.title as string) ?? 'Choose your Basalt vault folder',
        properties: ['openDirectory', 'createDirectory'],
      });
      return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
    }

    case 'open_in_system': {
      const target = args.path as string;
      if (target) return shell.openPath(target);
      return;
    }

    case 'flush_and_close': {
      handleFlushAndClose(window);
      return;
    }

    case 'host_clipboard_read_text':
      return clipboard.readText();

    case 'host_clipboard_write_text': {
      await clipboard.write([new ClipboardItem({ 'text/plain': (args.text as string) ?? '' })]);
      return;
    }

    case 'host_clipboard_write_html': {
      const html = (args.html as string) ?? '';
      const fallback = (args.fallback as string) ?? '';
      await clipboard.write([
        new ClipboardItem({
          'text/html': html,
          'text/plain': fallback,
        }),
      ]);
      return;
    }

    case 'host_clipboard_read_image': {
      // Normalise to raw RGBA + dimensions, which is what the save boundary
      // expects (ADR-041). Encoded bytes would force a decode/encode cycle.
      try {
        const items = await clipboard.read();
        for (const item of items) {
          const mime = item.types.find((type) => type.startsWith('image/'));
          if (!mime) continue;
          const blob = await item.getType(mime);
          if (!(blob instanceof Blob)) continue;
          const image = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()));
          const size = image.getSize();
          if (size.width === 0 || size.height === 0) continue;
          return {
            rgba: toBase64(image.toBitmap()),
            width: size.width,
            height: size.height,
          };
        }
      } catch {
        // Empty or non-image clipboard is not an error.
      }
      return null;
    }

    case 'host_clipboard_write_image': {
      const data = args.data as string;
      if (!data) return;
      const buf = fromBase64(data);
      const image = nativeImage.createFromBuffer(buf);
      const pngBuffer = image.toPNG();
      await clipboard.write([
        new ClipboardItem({ 'image/png': new Blob([pngBuffer], { type: 'image/png' }) }),
      ]);
      return;
    }

    case 'host_window': {
      const action = args.action as string;
      switch (action) {
        case 'show':
          window?.show();
          return;
        case 'set_focus':
          window?.focus();
          return;
        case 'minimize':
          window?.minimize();
          return;
        case 'toggle_maximize':
          if (window?.isMaximized()) window.unmaximize();
          else window?.maximize();
          return;
        case 'maximize':
          window?.maximize();
          return;
        case 'unmaximize':
          window?.unmaximize();
          return;
        case 'is_maximized':
          return window?.isMaximized() ?? false;
        case 'close':
          window?.close();
          return;
        default:
          return;
      }
    }

    default:
      return null;
  }
}
