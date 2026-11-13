/** Capabilities the static renderer needs from its host surface. */
export interface InlineRenderHost {
  /** Resolve a vault-relative target to a loadable URL (media embeds). */
  resolveAsset?(target: string): string | null;
}

export interface InlineRenderOptions {
  host?: InlineRenderHost;
  /** Node names the renderer had no case for. Tests assert this stays empty. */
  unhandled?: Set<string>;
}
