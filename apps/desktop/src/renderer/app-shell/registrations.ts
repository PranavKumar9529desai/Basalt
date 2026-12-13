import { createElement, lazy, useLayoutEffect } from "react";
import { ttiMark } from "./tti";
import { ASSET_VIEW_EXTENSIONS, LEAF_EXTENSIONS } from "@workspace/ui";
import {
  resolveIcon,
  BacklinksViewIcon,
  CalendarViewIcon,
  CanvasViewIcon,
  FilesViewIcon,
  GraphViewIcon,
  OutgoingLinksViewIcon,
  TagsViewIcon,
} from "@workspace/ui/components/icons";
import {
  previewRegistry,
  viewRegistry,
  type ViewProps,
} from "@workspace/views";

import { FileExplorerView } from "./views/FileExplorer";
import { EmptyTabView } from "./views/EmptyTabView";
const SearchView = lazy(() =>
  import("./views/SearchView").then((m) => ({ default: m.SearchView })),
);
const BookmarksView = lazy(() =>
  import("./views/BookmarksView").then((m) => ({ default: m.BookmarksView })),
);
const RecentFilesView = lazy(() =>
  import("./views/RecentFilesView").then((m) => ({
    default: m.RecentFilesView,
  })),
);

// Right-dock views are not needed to render the initial workspace. Keep their
// registries synchronous, but defer each implementation until its tab is
// activated; this removes their feature graphs from the critical entry chunk.
const Backlinks = lazy(() =>
  import("./views/Backlinks").then((m) => ({ default: m.BacklinksView })),
);
const OutgoingLinks = lazy(() =>
  import("./views/OutgoingLinks").then((m) => ({
    default: m.OutgoingLinksView,
  })),
);
const Tags = lazy(() =>
  import("./views/Tags").then((m) => ({ default: m.TagsView })),
);
const CalendarView = lazy(() =>
  import("./views/CalendarView").then((m) => ({ default: m.CalendarView })),
);
const EditorLensView = lazy(() =>
  import("./views/EditorLens").then((m) => ({ default: m.EditorLensView })),
);
const AssetsView = lazy(() =>
  import("./views/AssetsView").then((m) => ({ default: m.AssetsView })),
);

let editorPrefetchPromise: Promise<{
  default: React.ComponentType<ViewProps>;
}> | null = null;

/**
 * Speculative prefetch for the editor chunk on warm boots where an active
 * markdown tab is restored. Fires as soon as the boot query resolves so the
 * 200ms chunk eval overlaps React's workspace mount.
 */
const Markdown = lazy(() => {
  if (editorPrefetchPromise) return editorPrefetchPromise;
  return import("../features/editor/components/EditorView").then((m) => {
    ttiMark("editor_chunk_loaded");
    return { default: m.EditorView };
  });
});
/** Shell-level wrapper — captures editor DOM commit for the mount profiler. */
function MarkdownLeaf(props: ViewProps) {
  useLayoutEffect(() => {
    ttiMark("editor_committed");
  });
  return createElement(Markdown, props);
}

// Graph is the only leaf that pulls in WebGL + a wasm force-sim worker — keep
// it out of the startup bundle (ADR-005: lazy-load non-critical panels).
const Graph = lazy(() =>
  import("../features/graph").then((m) => ({ default: m.Graph })),
);
// Canvas pulls in WebGL2 viewport renderer — lazy-load like graph.
const Canvas = lazy(() =>
  import("../features/canvas/components/CanvasView").then((m) => ({
    default: m.CanvasView,
  })),
);
// Drawing pulls in Excalidraw engine — lazy-load like graph and canvas.
const Drawing = lazy(() =>
  import("../features/drawing").then((m) => ({ default: m.DrawingView })),
);
// Kanban pulls in the board leaf UI — lazy-load like the other document
// leaves; the marker route (`kanban-plugin:` frontmatter) is resolved by the
// backend document classifier (`classify_entry`, see `shared/openEntry.ts`).
const Kanban = lazy(() =>
  import("../features/kanban").then((m) => ({ default: m.KanbanView })),
);
// Bases pulls in the virtualized table leaf — lazy like the other document leaves.
const Base = lazy(() =>
  import("../features/bases/components/BasesView").then((m) => ({
    default: m.BasesView,
  })),
);
// Folder view is the dedicated `folder://` leaf — lazy like the other leaves.
const FolderView = lazy(() =>
  import("../features/folder-view/components/FolderView").then((m) => ({
    default: m.FolderView,
  })),
);
// Calendar pulls in the FullCalendar leaf UI — lazy-load like the other
// document leaves; the marker route (`calendar-plugin:` frontmatter) is
// resolved by the backend document classifier (`classify_entry`).
const EventCalendar = lazy(() =>
  import("../features/calendar/components/EventCalendarView").then((m) => ({
    default: m.EventCalendarView,
  })),
);
const AssetView = lazy(() =>
  import("./views/AssetView").then((m) => ({ default: m.AssetView })),
);

// Import the COMPONENT module, not the feature barrel (same rule and reason
// as Overlays.tsx): the barrels re-export the full leaf surface —
// `features/canvas` pulls in `CanvasView` and its WebGL2 viewport — so a
// barrel import would ship the whole canvas graph to render a preview card.
const DrawingPreview = lazy(() =>
  import("../features/drawing/components/DrawingPreview").then((m) => ({
    default: m.DrawingPreview,
  })),
);
const KanbanPreview = lazy(() =>
  import("../features/kanban/components/KanbanPreview").then((m) => ({
    default: m.KanbanPreview,
  })),
);
const CanvasPreview = lazy(() =>
  import("../features/canvas/components/CanvasPreview").then((m) => ({
    default: m.CanvasPreview,
  })),
);
const CalendarPreview = lazy(() =>
  import("../features/calendar/components/CalendarPreview").then((m) => ({
    default: m.CalendarPreview,
  })),
);

/**
 * Boot-time view registrations.
 *
 * Explicit list — imported once by Shell for its side effects.
 * The set of live views is deterministic and greppable from this file.
 * First-party views and future plugins use the identical registration
 * path.
 */
// EditorLens is a dev-build surface over the editor recorder; the guard keeps
// both the registration and the lazily-imported panel out of production chunks.
if (import.meta.env.DEV || __VITE_BENCH__) {
  viewRegistry.register({
    type: "editor-lens",
    name: "EditorLens",
    icon: resolveIcon("gauge")!,
    placement: "both",
    side: "right",
    component: EditorLensView,
    defaultOpen: false,
  });
}

viewRegistry.register({
  type: "file-explorer",
  name: "Files",
  icon: FilesViewIcon,
  placement: "both",
  side: "left",
  component: FileExplorerView,
});

viewRegistry.register({
  type: "search",
  name: "Search",
  icon: resolveIcon("search")!,
  placement: "both",
  side: "left",
  component: SearchView,
});

viewRegistry.register({
  type: "bookmarks",
  name: "Bookmarks",
  icon: resolveIcon("bookmark")!,
  placement: "both",
  side: "left",
  component: BookmarksView,
});

viewRegistry.register({
  type: "recent-files",
  name: "Recent files",
  icon: resolveIcon("clock")!,
  placement: "both",
  side: "left",
  component: RecentFilesView,
});

viewRegistry.register({
  type: "backlinks",
  name: "Backlinks",
  icon: BacklinksViewIcon,
  placement: "both",
  side: "right",
  component: Backlinks,
});

viewRegistry.register({
  type: "outgoing-links",
  name: "Outgoing links",
  icon: OutgoingLinksViewIcon,
  placement: "both",
  side: "right",
  component: OutgoingLinks,
});

viewRegistry.register({
  type: "tags",
  name: "Tags",
  icon: TagsViewIcon,
  placement: "both",
  side: "right",
  component: Tags,
});

viewRegistry.register({
  type: "assets",
  name: "Assets",
  icon: resolveIcon("paperclip")!,
  placement: "both",
  side: "right",
  component: AssetsView,
});

viewRegistry.register({
  type: "empty",
  name: "New tab",
  placement: "pane",
  component: EmptyTabView,
  canRename: false,
  canToggleMode: false,
});

viewRegistry.register({
  type: "markdown",
  name: "Markdown",
  icon: resolveIcon("file-text")!,
  placement: "both",
  extensions: [...LEAF_EXTENSIONS.markdown],
  dataMode: "text",
  component: MarkdownLeaf,
  canRename: true,
  canToggleMode: true,
});

viewRegistry.register({
  type: "graph",
  name: "Graph",
  icon: GraphViewIcon,
  placement: "both",
  component: Graph,
});

viewRegistry.register({
  type: "canvas",
  name: "Canvas",
  icon: CanvasViewIcon,
  placement: "both",
  extensions: [...LEAF_EXTENSIONS.canvas],
  dataMode: "text",
  component: Canvas,
  canRename: true,
});

viewRegistry.register({
  type: "drawing",
  name: "Drawing",
  icon: resolveIcon("pencil")!,
  placement: "both",
  extensions: [...LEAF_EXTENSIONS.drawing],
  dataMode: "text",
  component: Drawing,
  canRename: true,
});

viewRegistry.register({
  type: "asset",
  name: "Asset",
  icon: resolveIcon("photo")!,
  placement: "pane",
  extensions: [...ASSET_VIEW_EXTENSIONS],
  dataMode: "binary",
  priority: "builtin",
  component: AssetView,
  canRename: false,
  canToggleMode: false,
});

viewRegistry.register({
  type: "folder",
  name: "Folder",
  icon: resolveIcon("folder")!,
  placement: "pane",
  component: FolderView,
});

viewRegistry.register({
  type: "base",
  name: "Base",
  icon: resolveIcon("table")!,
  placement: "both",
  extensions: [...LEAF_EXTENSIONS.bases],
  dataMode: "text",
  component: Base,
  canRename: true,
});

viewRegistry.register({
  type: "kanban",
  name: "Kanban",
  icon: resolveIcon("layout-kanban")!,
  placement: "both",
  extensions: [...LEAF_EXTENSIONS.kanban],
  dataMode: "text",
  component: Kanban,
  canRename: true,
});

viewRegistry.register({
  type: "daily-calendar",
  name: "Calendar",
  icon: CalendarViewIcon,
  placement: "dock",
  side: "right",
  component: CalendarView,
});

viewRegistry.register({
  type: "calendar",
  name: "Calendar",
  icon: CalendarViewIcon,
  placement: "pane",
  extensions: [...LEAF_EXTENSIONS.calendar],
  dataMode: "text",
  component: EventCalendar,
  canRename: true,
});
// Rich previews for the search modal. Every document kind declares one: a
// missing entry silently degrades to raw markdown, which is how calendar notes
// used to render.
previewRegistry.register({
  type: "drawing",
  component: DrawingPreview,
});
previewRegistry.register({
  type: "kanban",
  component: KanbanPreview,
});
previewRegistry.register({
  type: "canvas",
  component: CanvasPreview,
});
previewRegistry.register({
  type: "calendar",
  component: CalendarPreview,
});

if (typeof window !== "undefined") {
  setTimeout(() => {
    // Prefetch failures are swallowed here: previews still lazy-load on
    // demand, and a torn-down environment has nothing left to prefetch.
    const prefetch = (load: () => Promise<unknown>) => {
      try {
        void load().catch(() => undefined);
      } catch {
        // Environment already gone (e.g. test teardown) — nothing to prefetch.
      }
    };
    prefetch(() => import("../features/drawing/components/DrawingPreview"));
    prefetch(() => import("../features/kanban/components/KanbanPreview"));
    prefetch(() => import("../features/canvas/components/CanvasPreview"));
    prefetch(() => import("../features/calendar/components/CalendarPreview"));
  }, 50);
}
