import type { HostEndpoint } from '../../../../../packages/platform/src/hostEndpoints';
import { handleFlushAndClose } from '../lifecycle';
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, nativeImage, session, shell } from 'electron';
import { coreHost } from '../coreHost';
import { benchSession } from './benchSession';
import { applySessionSpellcheckLanguages } from '../spellcheck';
import { getAppUpdater } from '../updater';
import { mintWidget, widgetUrl } from '../widgetScheme';

/**
 * First-party host capabilities.
 *
 * These names are the contract with `@workspace/platform` — no framework SDK is
 * emulated here (ADR-091 §8.1/§8.3). Each entry is a single OS concern the
 * renderer cannot do itself: native dialogs, shell escapes, the OS clipboard and
 * window chrome.
 */
const HOST_COMMANDS: Record<HostEndpoint, true> = {
  host_open_url: true,
  host_open_path: true,
  host_reveal_in_folder: true,
  host_clipboard_read_text: true,
  host_clipboard_write_text: true,
  host_clipboard_write_html: true,
  host_clipboard_read_image: true,
  host_clipboard_read_payload: true,
  host_clipboard_write_image: true,
  host_widget_mint: true,
  host_window: true,
  host_spellcheck_get_languages: true,
  host_spellcheck_set_languages: true,
  host_spellcheck_add_word: true,
  host_trash_paths: true,
  open_vault_dialog: true,
  open_in_system: true,
  flush_and_close: true,
  get_process_metrics: true,
  host_bench_session: true,
  host_update_get_state: true,
  host_update_check: true,
  host_update_download: true,
  host_update_install: true,
  host_update_set_auto_check: true,
};

export function isHostCommand(command: string): command is HostEndpoint {
  return Object.hasOwn(HOST_COMMANDS, command);
}

function toBase64(buffer: Buffer): string {
  return buffer.toString('base64');
}

function fromBase64(data: string): Buffer {
  return Buffer.from(data, 'base64');
}

const PREFERRED_IMAGE_MIMES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/svg+xml',
] as const;

function pickClipboardImageMime(types: readonly string[]): string | undefined {
  return (
    PREFERRED_IMAGE_MIMES.find((mime) => types.includes(mime)) ??
    types.find((type) => type.startsWith('image/'))
  );
}

/** Chromium records the page a copy came from in a raw OS clipboard format;
 *  Linux and macOS spell it differently. */
const SOURCE_URL_FORMATS = ['chromium/x-source-url', 'org.chromium.source-url'] as const;

/** Hard cap before the HTML reaches the (in-process) Rust parser: an unbounded
 *  parse freezes the host, so past that the paste degrades to its plain text. */
const PASTE_HTML_MAX_BYTES = 8 * 1024 * 1024;

/** Decode an OS-provided string; a malformed value is absent, not an error. */
async function decodeUtf8(blob: Blob): Promise<string | null> {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

interface ClipboardPayload {
  html: string | null;
  plain: string;
  sourceUrl: string | null;
  formats: string[];
  /** HTML flavour exceeded {@link PASTE_HTML_MAX_BYTES} and was dropped. */
  truncated: boolean;
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { code?: unknown; message?: unknown };
  if (record.code === 'ENOENT') return true;
  return typeof record.message === 'string' && /\bENOENT\b/i.test(record.message);
}

/** Every text flavour of one clipboard read, for the paste normalizer. */
async function readClipboardPayload(): Promise<ClipboardPayload> {
  const payload: ClipboardPayload = {
    html: null,
    plain: '',
    sourceUrl: null,
    formats: [],
    truncated: false,
  };
  let items: ClipboardItem[] = [];
  try {
    items = await clipboard.read();
  } catch {
    // An unreadable clipboard is a valid answer (empty), never a crash.
  }
  payload.formats = [...new Set(items.flatMap((item) => item.types))];

  for (const item of items) {
    // One unreadable flavour must not cost the whole paste its text.
    try {
      if (!payload.plain && item.types.includes('text/plain')) {
        const blob = await item.getType('text/plain');
        payload.plain = blob instanceof Blob ? await blob.text() : String(blob);
      }
      if (payload.html === null && !payload.truncated && item.types.includes('text/html')) {
        const blob = await item.getType('text/html');
        if (blob instanceof Blob) {
          // Cap before the text ever reaches the parser.
          if (blob.size > PASTE_HTML_MAX_BYTES) payload.truncated = true;
          else payload.html = await blob.text();
        }
      }
      if (payload.sourceUrl === null) {
        for (const format of SOURCE_URL_FORMATS) {
          // Raw OS formats are read through Electron's custom-format spelling.
          const type = `electron application/osclipboard;format="${format}"`;
          if (!item.types.includes(type)) continue;
          const blob = await item.getType(type);
          if (blob instanceof Blob) payload.sourceUrl = await decodeUtf8(blob);
        }
      }
    } catch {
      // Keep whatever was read; the caller falls back to the flavours we have.
    }
  }
  return payload;
}

export async function handleHostCommand(
  command: HostEndpoint,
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

    case 'host_reveal_in_folder': {
      const target = args.path as string;
      if (target) shell.showItemInFolder(target);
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
      if (!target) return;
      const safePath = (await coreHost.call('resolve_system_open_path', { path: target })) as string;
      return shell.openPath(safePath);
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
      // Return the encoded clipboard image bytes + MIME directly rather than
      // decoding to a raw bitmap (nativeImage.toBitmap() outputs BGRA, not RGBA).
      try {
        const items = await clipboard.read();
        for (const item of items) {
          const mime = pickClipboardImageMime(item.types);
          if (!mime) continue;
          const blob = await item.getType(mime);
          if (!(blob instanceof Blob)) continue;
          const bytes = Buffer.from(await blob.arrayBuffer());
          if (bytes.length === 0) continue;
          return {
            data: toBase64(bytes),
            mime,
          };
        }
      } catch {
        // Empty or non-image clipboard is not an error.
      }
      return null;
    }

    case 'host_clipboard_read_payload':
      return readClipboardPayload();

    case 'host_clipboard_write_image': {
      const data = args.data as string;
      if (!data) return;
      const buf = fromBase64(data);
      const image = nativeImage.createFromBuffer(buf);
      const pngBuffer = image.toPNG();
      await clipboard.write([
        new ClipboardItem({ 'image/png': new Blob([Uint8Array.from(pngBuffer)], { type: 'image/png' }) }),
      ]);
      return;
    }

    case 'host_widget_mint': {
      // An `.html` asset is served only over `widget://` (ADR-104). The
      // renderer names a vault-relative path; main validates it against the
      // active vault and returns the opaque widget URL. Any rejection (not a
      // vault-relative `.html`, symlink, oversize, no vault) is "not a
      // widget", so the caller gets `null` and falls back to the card.
      const relativePath = args.path as string;
      const vaultRoot = coreHost.activeVaultRoot();
      if (!relativePath || !vaultRoot) return null;
      try {
        return widgetUrl(await mintWidget(vaultRoot, relativePath));
      } catch {
        return null;
      }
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

    case 'host_spellcheck_get_languages':
      return {
        available: session.defaultSession.availableSpellCheckerLanguages,
        active: session.defaultSession.getSpellCheckerLanguages(),
        platform: process.platform,
      };

    case 'host_spellcheck_set_languages': {
      const requested = Array.isArray(args.languages)
        ? args.languages.filter((item): item is string => typeof item === 'string')
        : [];
      return applySessionSpellcheckLanguages(
        session.defaultSession,
        process.platform,
        requested,
        app.getLocale(),
      );
    }

    case 'host_spellcheck_add_word': {
      const word = typeof args.word === 'string' ? args.word.trim() : '';
      if (!word) return false;
      return session.defaultSession.addWordToSpellCheckerDictionary(word);
    }

    case 'host_trash_paths': {
      const paths = Array.isArray(args.paths)
        ? args.paths.filter((p): p is string => typeof p === 'string')
        : [];
      const prepared = (await coreHost.call('prepare_delete_paths', { paths })) as {
        plan_id: string;
        targets: string[];
      };
      const trashedPaths: string[] = [];
      let trashError: unknown = null;
      let finalizeError: unknown = null;
      try {
        for (const absPath of prepared.targets) {
          try {
            await shell.trashItem(absPath);
            trashedPaths.push(absPath);
          } catch (err) {
            if (isNotFoundError(err)) {
              trashedPaths.push(absPath);
            } else if (trashError === null) {
              trashError = err;
            }
          }
        }
      } finally {
        try {
          await coreHost.call('finalize_delete_paths', {
            plan_id: prepared.plan_id,
            trashed_paths: trashedPaths,
          });
        } catch (err) {
          finalizeError = err;
        }
      }
      if (trashError !== null) {
        if (finalizeError !== null) {
          console.error('[host_trash_paths] finalize_delete_paths failed after trash error:', finalizeError);
        }
        throw trashError;
      }
      if (finalizeError !== null) {
        throw finalizeError;
      }
      return { success: true };
    }

    case 'host_bench_session':
      return benchSession.handle(args, window);

    case 'host_update_get_state':
      return getAppUpdater().getState();

    case 'host_update_check':
      return getAppUpdater().checkForUpdates({ manual: true });

    case 'host_update_download':
      return getAppUpdater().downloadUpdate();

    case 'host_update_install':
      return getAppUpdater().installUpdate();

    case 'host_update_set_auto_check':
      return getAppUpdater().setAutoCheck(args.enabled === true);

    case 'get_process_metrics': {
      const nodeMem = process.memoryUsage();
      return [
        ...app.getAppMetrics().map((m) => ({
          type: m.type,
          pid: m.pid,
          rssKb: m.memory.workingSetSize,
          privateKb: m.memory.privateBytes,
          cpuPercent: m.cpu.percentCPUUsage,
        })),
        {
          type: 'MainHeap',
          pid: process.pid,
          rssKb: Math.round(nodeMem.rss / 1024),
          privateKb: Math.round(nodeMem.heapUsed / 1024),
          cpuPercent: 0,
        },
      ];
    }

    default:
      throw new Error(`unhandled host command: ${command}`);
  }
}
