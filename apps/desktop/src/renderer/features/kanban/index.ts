// Lazy UI entry for the kanban feature.

// TEMPORARY (until T14): pre-existing compatibility exports. Runtime API lives
// only in `./runtime`.
import { lazy } from "react";

export const KanbanView = lazy(() =>
  import("./components/KanbanView").then((m) => ({ default: m.KanbanView })),
);
