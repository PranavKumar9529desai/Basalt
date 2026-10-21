import type { ComponentType } from "react";
import type { ViewProps } from "./view-props";

/** Which side dock a view lives in. */
export type ViewSide = "left" | "right";

/** Where a view is allowed to be mounted in the workbench. */
export type ViewPlacement = "dock" | "pane" | "both";

/**
 * Icon component for the view — used by dock tab switchers, central tab strips,
 * and command palette / ribbon items.
 */
export type ViewIconType = ComponentType<{
  size?: number;
  stroke?: number;
  className?: string;
}>;

/**
 * Optional header content rendered inside the dock's header strip while
 * this view is active (e.g. the file explorer's new-note/folder actions).
 */
export type ViewHeaderActionsType = ComponentType<Record<string, never>>;

/** Supported view component signatures for docks and panes. */
export type ViewComponent =
  | ComponentType<ViewProps>
  | ComponentType<Record<string, never>>;

/** Resolution priority among views claiming the same path. */
export type ViewPriority = "builtin" | "default" | "option";

interface ViewDescriptorBase {
  /** Stable unique id, e.g. "markdown", "file-explorer", "backlinks", "canvas". */
  type: string;
  /** Human-readable name shown in tab switchers, tooltips, and headers. */
  name: string;
  /** Optional icon for tab headers, switcher strips, and navigation icons. */
  icon?: ViewIconType;
  /** Where this view may be mounted. Defaults to "both". */
  placement?: ViewPlacement;
  /** Default side dock if placed in a dock. */
  side?: ViewSide;
  /** The view's component. Supports both dock and pane renderers. */
  component: ViewComponent;
  /** Optional actions rendered in the dock header while active. */
  headerActions?: ViewHeaderActionsType;
  /** Whether the view can be closed. Defaults to true. */
  closable?: boolean;
  /** Whether the view participates in boot-time dock defaults. */
  defaultOpen?: boolean;
  /** Which side docks may host this view. Defaults to [side] or both if omitted. */
  dockable?: ViewSide[];
  /** Whether the view supports the pin affordance in its tab strip. */
  canPin?: boolean;
  /** Whether the view's component stays mounted while hidden behind another tab. */
  keepAlive?: boolean;
  /** Owning plugin ID if registered dynamically by a plugin. */
  pluginId?: string;
  /** Whether the leaf header chrome should display note rename affordance. */
  canRename?: boolean;
  /** Whether the leaf header chrome should display view/edit mode toggle. */
  canToggleMode?: boolean;
}

/** A view that claims file extensions; its data mode gates eligibility by content. */
type FileOwnedView = ViewDescriptorBase & {
  /** File extensions this view handles in the editor pane, e.g. [".md", ".canvas"]. */
  extensions: string[];
  /** Whether the view takes text or binary content. */
  dataMode: "text" | "binary";
};

type NonFileOwnedView = ViewDescriptorBase & {
  extensions?: undefined;
  dataMode?: "text" | "binary" | "none";
};

/**
 * A registrable workbench view descriptor unifying both dock panels and
 * central tab panes.
 */
export type ViewDescriptor = (FileOwnedView | NonFileOwnedView) & {
  /** Resolution priority. Defaults to "builtin". */
  priority?: ViewPriority;
};
