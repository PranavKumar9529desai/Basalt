import { protocol, net } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function registerAssetSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'asset',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        // The renderer fetches `asset://` for image copy/paste and drawing
        // import. `supportFetchAPI` alone only allows same-origin calls;
        // without `corsEnabled` Chromium rejects the request outright
        // ("Cross origin requests are only supported for protocol schemes").
        corsEnabled: true,
        stream: true,
        bypassCSP: true,
      },
    },
  ]);
}

export function setupAssetProtocol(getVaultRoot: () => string | null): void {
  protocol.handle('asset', (request) => {
    try {
      // `asset://localhost/<path>` — `localhost` is the required authority
      // sentinel for a standard scheme, not a host; the path is the file.
      const url = new URL(request.url);
      let filePath = decodeURIComponent(url.pathname);

      // Strip leading slash on Windows drive letters: /C:/path -> C:/path
      if (process.platform === 'win32' && /^\/[a-zA-Z]:/.test(filePath)) {
        filePath = filePath.slice(1);
      }

      // If relative, resolve against vault root
      if (!path.isAbsolute(filePath)) {
        const root = getVaultRoot();
        if (root) {
          filePath = path.join(root, filePath);
        }
      }

      const absoluteNormalized = path.resolve(filePath);
      // pathToFileURL encodes spaces/`#`/`?`; interpolating into `file://`
      // leaves them raw and net.fetch rejects or truncates the path.
      return net.fetch(pathToFileURL(absoluteNormalized).toString());
    } catch (err) {
      console.error('[Protocol:asset] Failed to serve asset:', request.url, err);
      return new Response('Asset not found', { status: 404 });
    }
  });
}
