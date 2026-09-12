import type { ComponentType } from "react";

/** Which side dock a view lives in. */
export type ViewSide = "left" | "right";

/**
 * Icon component for the view — used by dock tab switchers and (later)
 * ribbon items derived from registered views. Tabler icons match this
 * signature.
 */
export type ViewIconType = ComponentType<{
  size?: number;
  stroke?: number;
}>;

/**
 * Optional header content rendered inside the dock's header strip while
 * this view is active (e.g. the file explorer's new-note/folder actions).
 * Rendered as `<ActiveView.headerActions />` so it can use app context.
 */
export type ViewHeaderActionsType = ComponentType<Record<string, never>>;

/**
 * A registrable workbench view (ADR-018).
 *
 * Views are the unit of UI contribution: side docks render whatever is
 * registered for their side; nothing imports a view directly. First-party
 * features and future plugins use the identical registration path.
 */
export interface ViewDescriptor {
  /** Stable unique id, e.g. "file-explorer", "backlinks". */
  type: string;
  /** Human-readable name shown in tab switchers and tooltips. */
  name: string;
  icon: ViewIconType;
  side: ViewSide;
  /** The view's content. Self-contained: reads app context / stores. */
  component: ComponentType<Record<string, never>>;
  /** Optional actions rendered in the dock header while active. */
  headerActions?: ViewHeaderActionsType;
  /**
   * Whether the view can be closed from the dock (ADR-051). Defaults to
   * true. Non-closable views (e.g. the file explorer) render no close
   * affordance and `dockCloseTab` is a no-op for them.
   */
  closable?: boolean;
  /**
   * Whether the view participates in boot-time dock defaults (ADR-051).
   * Defaults to true; views that should only appear when explicitly
   * activated set false. Only consulted when no persisted dock layout
   * exists for the side.
   */
  defaultOpen?: boolean;
  /**
   * Which side docks may host this view. Defaults to `[side]`. A view
   * registered with `dockable: ["left", "right"]` may be dragged between
   * docks once cross-dock drag lands (Phase 3+).
   */
  dockable?: ViewSide[];
  /**
   * Whether the view supports the pin affordance in its tab strip
   * (ADR-051). Defaults to true.
   */
  canPin?: boolean;
  /**
   * Whether the view's component stays mounted while hidden behind another
   * tab in the same dock group (ADR-051 keep-alive). Defaults to true —
   * scroll/state survives tab switches. Set false for views that are cheap
   * to remount and must not hold stale state.
   */
  keepAlive?: boolean;
}
