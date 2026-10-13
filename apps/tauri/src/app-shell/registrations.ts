import { createElement, lazy, useLayoutEffect } from "react";
import { ttiMark } from "./tti";
import {
  IconFileText,
  IconFolder,
  IconLink,
  IconTag,
  IconPaperclip,
  IconPencil,
  IconCalendar,
  IconCalendarMonth,
  IconLayoutKanban,
  IconArtboard,
  IconNetwork,
} from "@tabler/icons-react";
import { LEAF_EXTENSIONS } from "@workspace/ui";
import {
  leafRegistry,
  previewRegistry,
  viewRegistry,
  type LeafProps,
} from "@workspace/views";

import { FileExplorerView } from "./views/FileExplorer";
const SearchView = lazy(() =>
  import("./views/SearchView").then((m) => ({ default: m.SearchView })),
);
const BookmarksView = lazy(() =>
  import("./views/BookmarksView").then((m) => ({ default: m.BookmarksView })),
);
const RecentFilesView = lazy(() =>
  import("./views/RecentFilesView").then((m) => ({ default: m.RecentFilesView })),
);
import {
  IconBookmark,
  IconClock,
  IconSearch,
} from "@tabler/icons-react";

// Right-dock views are not needed to render the initial workspace. Keep their
// registries synchronous, but defer each implementation until its tab is
// activated; this removes their feature graphs from the critical entry chunk.
const Backlinks = lazy(() =>
  import("./views/Backlinks").then((m) => ({ default: m.BacklinksView })),
);
const Tags = lazy(() =>
  import("./views/Tags").then((m) => ({ default: m.TagsView })),
);
const CalendarView = lazy(() =>
  import("./views/CalendarView").then((m) => ({ default: m.CalendarView })),
);
const AssetsView = lazy(() =>
  import("./views/AssetsView").then((m) => ({ default: m.AssetsView })),
);
import type { BootResult } from "../features/vault";

let editorPrefetchPromise: Promise<{
  default: React.ComponentType<LeafProps>;
}> | null = null;

/**
 * Speculative prefetch for the editor chunk on warm boots where an active
 * markdown tab is restored. Fires as soon as invoke("boot") resolves so the
 * 200ms chunk eval overlaps React's workspace mount.
 */
export function prefetchEditorChunk(): void {
  if (!editorPrefetchPromise) {
    editorPrefetchPromise =
      import("../features/editor/components/EditorView").then((m) => {
        ttiMark("editor_chunk_loaded");
        return { default: m.EditorView };
      });
  }
}

/** Gate: only prefetch on warm boot with open markdown tabs — cold splash skips. */
export function shouldPrefetchEditor(boot: BootResult): boolean {
  if (!boot.vault_path) return false;
  const snap = boot.workspace?.tabsWorkspace as
    | { tabs?: Record<string, { leafType?: string }> }
    | undefined;
  if (snap?.tabs) {
    const tabs = Object.values(snap.tabs);
    if (tabs.length === 0) return false;
    return tabs.some((t) => !t.leafType || t.leafType === "markdown");
  }
  return true;
}

const Markdown = lazy(() => {
  if (editorPrefetchPromise) return editorPrefetchPromise;
  return import("../features/editor/components/EditorView").then((m) => {
    ttiMark("editor_chunk_loaded");
    return { default: m.EditorView };
  });
});
/** Shell-level wrapper — captures editor DOM commit for the mount profiler. */
function MarkdownLeaf(props: LeafProps) {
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
  import("../features/canvas").then((m) => ({ default: m.CanvasView })),
);
// Drawing pulls in Excalidraw engine — lazy-load like graph and canvas.
const Drawing = lazy(() =>
  import("../features/drawing").then((m) => ({ default: m.DrawingView })),
);
// Kanban pulls in the board leaf UI — lazy-load like the other document
// leaves; the marker route (`kanban-plugin:` frontmatter) is resolved by
// `shared/resolveLeafType.ts`.
const Kanban = lazy(() =>
  import("../features/kanban").then((m) => ({ default: m.KanbanView })),
);
// Calendar pulls in the FullCalendar leaf UI — lazy-load like the other
// document leaves; the marker route (`calendar-plugin:` frontmatter) is
// resolved by `shared/resolveLeafType.ts`.
const EventCalendar = lazy(() =>
  import("../features/calendar").then((m) => ({
    default: m.EventCalendarView,
  })),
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

/**
 * Boot-time view registrations.
 *
 * Explicit list — imported once by Shell for its side effects.
 * The set of live views is deterministic and greppable from this file.
 * First-party views and future plugins use the identical registration
 * path.
 */
viewRegistry.register({
  type: "file-explorer",
  name: "Files",
  icon: IconFolder,
  side: "left",
  component: FileExplorerView,
});

viewRegistry.register({
  type: "search",
  name: "Search",
  icon: IconSearch,
  side: "left",
  component: SearchView,
});

viewRegistry.register({
  type: "bookmarks",
  name: "Bookmarks",
  icon: IconBookmark,
  side: "left",
  component: BookmarksView,
});

viewRegistry.register({
  type: "recent-files",
  name: "Recent files",
  icon: IconClock,
  side: "left",
  component: RecentFilesView,
});

viewRegistry.register({
  type: "backlinks",
  name: "Backlinks",
  icon: IconLink,
  side: "right",
  component: Backlinks,
});
viewRegistry.register({
  type: "tags",
  name: "Tags",
  icon: IconTag,
  side: "right",
  component: Tags,
});

viewRegistry.register({
  type: "calendar",
  name: "Calendar",
  icon: IconCalendarMonth,
  side: "right",
  component: CalendarView,
});

viewRegistry.register({
  type: "assets",
  name: "Assets",
  icon: IconPaperclip,
  side: "right",
  component: AssetsView,
});

leafRegistry.register({
  type: "markdown",
  name: "Markdown",
  icon: IconFileText,
  extensions: [...LEAF_EXTENSIONS.markdown],
  component: MarkdownLeaf,
  canToggleMode: true,
});
leafRegistry.register({
  type: "graph",
  name: "Graph",
  icon: IconNetwork,
  extensions: [],
  component: Graph,
});
leafRegistry.register({
  type: "canvas",
  name: "Canvas",
  icon: IconArtboard,
  extensions: [...LEAF_EXTENSIONS.canvas],
  component: Canvas,
  canRename: true,
});
leafRegistry.register({
  type: "drawing",
  name: "Drawing",
  icon: IconPencil,
  extensions: [...LEAF_EXTENSIONS.drawing],
  component: Drawing,
  canRename: true,
});
leafRegistry.register({
  type: "kanban",
  name: "Kanban",
  icon: IconLayoutKanban,
  extensions: [...LEAF_EXTENSIONS.kanban],
  component: Kanban,
  canRename: true,
});
leafRegistry.register({
  type: "calendar",
  name: "Calendar",
  icon: IconCalendar,
  extensions: [...LEAF_EXTENSIONS.calendar],
  component: EventCalendar,
});

// Rich previews for the search modal. Calendar notes are deliberately absent:
// no CalendarPreview component exists yet, so they fall back to the markdown
// PreviewView. That is a known gap, not an oversight — add a `calendar`
// entry here once the card is built.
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
