import type { AgentToolSpec } from "../catalog";
import { APP_CONTROL_TOOL_SPECS } from "./appControl";
import { BASES_TOOL_SPECS } from "./bases";
import { CANVAS_TOOL_SPECS } from "./canvas";
import { EDITOR_TOOL_SPECS } from "./editor";
import { GRAPH_TOOL_SPECS } from "./graph";
import { INSPECTION_TOOL_SPECS } from "./inspection";
import { LAYOUT_TOOL_SPECS } from "./layout";
import { OVERLAY_TOOL_SPECS } from "./overlays";
import { RECOVERY_TOOL_SPECS } from "./recovery";
import { TAB_MOTION_TOOL_SPECS } from "./tabMotion";
import { UI_TOOL_SPECS } from "./uiBridge";

/** Composed tool spec groups kept separate from `catalog.ts`. */
export const EXTRA_TOOL_SPECS: readonly AgentToolSpec[] = [
  ...BASES_TOOL_SPECS,
  ...CANVAS_TOOL_SPECS,
  ...GRAPH_TOOL_SPECS,
  ...INSPECTION_TOOL_SPECS,
  ...OVERLAY_TOOL_SPECS,
  ...RECOVERY_TOOL_SPECS,
  ...TAB_MOTION_TOOL_SPECS,
  ...APP_CONTROL_TOOL_SPECS,
  ...LAYOUT_TOOL_SPECS,
  ...EDITOR_TOOL_SPECS,
  ...UI_TOOL_SPECS,
];
