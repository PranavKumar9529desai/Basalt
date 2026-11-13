/** Capabilities the static renderer needs from its host surface. */
export interface InlineRenderHost {
  /** Resolve a vault-relative target to a loadable URL (media embeds). */
  resolveAsset?(target: string): string | null;
}

/** `$$…$$` handling inside an inline-only container (a table cell). */
export type InlineDisplayMath = "inline" | "raw";

export interface InlineRenderOptions {
  host?: InlineRenderHost;
  /** Defaults to "inline": display math is block-level, a cell is not. */
  displayMath?: InlineDisplayMath;
  /** Node names the renderer had no case for. Tests assert this stays empty. */
  unhandled?: Set<string>;
}
