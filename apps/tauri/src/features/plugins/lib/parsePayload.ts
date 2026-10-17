/**
 * Safely decodes a plugin event payload which may arrive either as a JSON
 * string or an already-parsed JavaScript object.
 */
export function parsePluginPayload(payload: unknown): unknown {
  if (typeof payload === "string") {
    try {
      return JSON.parse(payload);
    } catch {
      return payload;
    }
  }
  return payload;
}
