import type { ComponentType } from "react";
import type { ViewIconType } from "./types";

/**
 * Minimal tab info passed to leaf components. Structural — the tabs
 * feature's TabModel is assignable to this.
 */
export interface LeafTabInfo {
  id: string;
  path: string;
  title: string;
  leafType?: string;
  /** Presentation mode for Markdown leaves. */
  viewMode?: "edit" | "reading";
  /** Transient: line to reveal once on open (search jump-to-line). Not persisted. */
  line?: number;
  /** Position in the tab's navigation history (Obsidian parity). The editor
   * uses it to tell an in-place path repoint from history back/forward (doc
   * changes — cached state must be dropped) versus a rename/move (same doc —
   * cache survives). */
  historyIndex?: number;
  /** Transient: focus the note body once after opening. Not persisted. */
  focusOnOpen?: boolean;
  /** Transient: enter the leaf's title-rename flow once on first show.
   * Set by note creation; cleared by the leaf after entering. Not persisted. */
  renameOnOpen?: boolean;
  /** Whether this tab view is currently deferred until focused (Obsidian parity). */
  isDeferred?: boolean;
}

export interface LeafProps {
  tab: LeafTabInfo;
  /** Id of the leaf's pane — lets leaves register per-pane singletons
   * (e.g. an editor controller) against this pane's lifecycle. */
  paneId: string;
}

/** Result of a leaf-initiated note rename (inline title commit). */
export type RenameResult =
  | { ok: true; path: string }
  | { ok: false; error: string };

/** An image read from the OS clipboard, for leaves whose native paste path
 *  cannot source one (e.g. the drawing canvas on WebKitGTK, where the
 *  paste event's dataTransfer frequently reports no image). `encoded` carries
 *  real compressed bytes (PNG/JPEG/…) with their MIME; `rgba` carries planar
 *  RGBA pixels plus dimensions and must be re-encoded (e.g. to PNG) by the
 *  caller (ADR-041 keeps dimensions with the pixel data). */
export type PastedImageData =
  | { kind: "encoded"; mime: string; data: Uint8Array }
  | {
      kind: "rgba";
      mime: string;
      data: Uint8Array;
      width: number;
      height: number;
    };

export interface LeafDescriptor {
  /** Stable unique id, e.g. "markdown", "basalt.views.tldraw", "myplugin.3d-viewer". */
  type: string;
  /** Human-readable name. */
  name: string;
  /** Optional icon (tab switchers, future UI derived from the registry). */
  icon?: ViewIconType;
  /** File extensions this leaf type handles, e.g. [".md", ".markdown", ".gltf"]. */
  extensions: string[];
  /** Data model handling mode for dynamic/custom leaves (ADR-049). */
  dataMode?: "text" | "binary" | "none";
  /** Owning plugin ID if registered dynamically by a plugin (ADR-049). */
  pluginId?: string;
  component: ComponentType<LeafProps>;
  /** Whether the leaf header chrome should display note rename affordance. */
  canRename?: boolean;
  /** Whether the leaf header chrome should display view/edit mode toggle. */
  canToggleMode?: boolean;
}
