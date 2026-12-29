import { expectSuccess, type EndpointTables } from "@workspace/platform";

export interface SaveAttachmentResult {
  path: string;
  name: string;
}

export async function saveImage(
  name: string,
  bytes: Uint8Array,
  notePath: string,
  endpoints?: EndpointTables,
): Promise<string | null> {
  try {
    if (!endpoints) throw new Error("Canvas endpoints unavailable");
    const res = await endpoints.bytes
      .save_attachment_bytes(
        {
          name,
          note_path: notePath,
        },
        bytes,
      )
      .then(expectSuccess);
    return res?.path ?? null;
  } catch (err) {
    console.error("Canvas paste: failed to save image", err);
    return null;
  }
}

export async function copyUri(
  uri: string,
  notePath: string,
  endpoints?: EndpointTables,
): Promise<SaveAttachmentResult | null> {
  try {
    if (!endpoints) throw new Error("Canvas endpoints unavailable");
    return await endpoints.queries
      .copy_attachment_from_path({
        source_path: fileUriToPath(uri),
        note_path: notePath,
      })
      .then(expectSuccess);
  } catch (err) {
    console.error("Canvas paste: failed to copy file", err);
    return null;
  }
}

/** `file:///home/u/a.png` → `/home/u/a.png`; plain paths pass through. */
export function fileUriToPath(uri: string): string {
  if (!uri.startsWith("file://")) return uri;
  return decodeURIComponent(uri.slice("file://".length));
}
