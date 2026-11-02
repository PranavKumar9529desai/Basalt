import { protocol, net } from 'electron';
import path from 'node:path';

export function registerAssetSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'asset',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        bypassCSP: true,
      },
    },
  ]);
}

export function setupAssetProtocol(getVaultRoot: () => string | null): void {
  protocol.handle('asset', (request) => {
    try {
      const url = new URL(request.url);
      let filePath = decodeURIComponent(url.pathname);
      if (url.host && url.host !== 'localhost') {
        filePath = decodeURIComponent(`${url.host}${url.pathname}`);
      }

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
      return net.fetch(`file://${absoluteNormalized}`);
    } catch (err) {
      console.error('[Protocol:asset] Failed to serve asset:', request.url, err);
      return new Response('Asset not found', { status: 404 });
    }
  });
}
