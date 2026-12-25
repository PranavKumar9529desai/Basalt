export interface TabData {
  id: string;
  title: string;
  icon?: unknown;
  /** Dropdown-only icon for tabs whose strip renders none (`view://` panes). */
  menuIcon?: unknown;
  isFile?: boolean;
  isActive?: boolean;
  isDirty?: boolean;
  isPinned?: boolean;
  canClose?: boolean;
  disabled?: boolean;
  /** External drop affordance driven by the pointer-drag path (e.g. an
   * accent slot shown on the hovered edge of a tab pill). Overrides the
   * internal HTML5-drop indicator while the pointer drag is active. */
  dropEdge?: "left" | "right";
}
