import "@workspace/ui/styles/editor.css";
import "@workspace/ui/styles/obsidian-bridge.css";
import type {
  BasaltView,
  ViewMountContext,
  WorkspaceLeafHandle,
} from "@workspace/app-api";
import type { KeybindingService } from "@workspace/keybindings/pure";
import type { ViewTabInfo } from "@workspace/app-api";
import type { EditorViewServices } from "../types";
import {
  createMarkdownLeafController,
  type MarkdownLeafController,
  type MarkdownLeafControllerOptions,
} from "../lib/controller/leafController";

export const MARKDOWN_VIEW_TYPE = "markdown";

export interface MarkdownEditorViewOptions {
  readonly services?: EditorViewServices;
  readonly keybindingService?: KeybindingService;
  readonly createLeafController?: (
    options: MarkdownLeafControllerOptions,
  ) => MarkdownLeafController;
}

/** Project a `WorkspaceLeafHandle` state record into the editor's `ViewTabInfo`. */
export function tabFromLeafState(
  leaf: WorkspaceLeafHandle,
  rawState?: unknown,
): ViewTabInfo {
  const state =
    rawState && typeof rawState === "object"
      ? (rawState as Record<string, unknown>)
      : leaf.state;
  const path = typeof state.path === "string" ? state.path : "";
  const title =
    typeof state.title === "string" && state.title.length > 0
      ? state.title
      : path;
  const viewMode =
    state.viewMode === "reading" || state.viewMode === "edit"
      ? state.viewMode
      : undefined;
  const line =
    typeof state.line === "number" && Number.isFinite(state.line)
      ? state.line
      : undefined;
  const subpath =
    typeof state.subpath === "string" && state.subpath.length > 0
      ? state.subpath
      : undefined;
  const docEpoch =
    typeof state.docEpoch === "number" && Number.isFinite(state.docEpoch)
      ? state.docEpoch
      : undefined;
  const viewState =
    state.viewState && typeof state.viewState === "object"
      ? state.viewState
      : undefined;

  const historySnapshot = leaf.getHistorySnapshot();
  return {
    id: leaf.id,
    path,
    title,
    viewType: leaf.viewType,
    viewMode,
    line,
    subpath,
    historyIndex:
      historySnapshot.entries.length > 0 ? historySnapshot.index : undefined,
    docEpoch,
    focusOnOpen: state.focusOnOpen === true,
    renameOnOpen: state.renameOnOpen === true,
    isDeferred: false,
    viewState,
  };
}

function resolveKeybindingService(
  ctx: ViewMountContext,
  override?: KeybindingService,
): KeybindingService {
  if (override) return override;
  const candidate = ctx.app.keymap as KeybindingService | undefined;
  if (candidate && typeof candidate.getCommandService === "function") {
    return candidate;
  }
  throw new Error(
    "MarkdownEditorView requires a KeybindingService on ctx.app.keymap or options.keybindingService.",
  );
}

function resolveServices(
  ctx: ViewMountContext,
  override?: EditorViewServices,
): EditorViewServices {
  const base = override;
  if (!base) {
    throw new Error(
      "MarkdownEditorView requires injected EditorViewServices.",
    );
  }
  return {
    ...base,
    endpoints: base.endpoints ?? ctx.app.endpoints,
    directTransport: base.directTransport ?? ctx.app.directTransport,
    documentAuthority: base.documentAuthority ?? ctx.app.documentAuthority,
    viewStates: base.viewStates ?? ctx.app.viewStates,
  };
}

/**
 * Native `BasaltView` implementation for the Markdown editor leaf mounted by
 * `ViewHost`. All editor DOM, header, conflict banner, status line, rail, and
 * context menu are driven imperatively by `MarkdownLeafController` without React.
 */
export function createMarkdownEditorBasaltView(
  options: MarkdownEditorViewOptions = {},
): BasaltView {
  let leafController: MarkdownLeafController | null = null;
  let leaf: WorkspaceLeafHandle | null = null;
  let disposed = false;

  const createLeaf =
    options.createLeafController ?? createMarkdownLeafController;

  return {
    type: MARKDOWN_VIEW_TYPE,
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      if (disposed) return;
      leaf = ctx.leaf;
      const services = resolveServices(ctx, options.services);
      const keybindingService = resolveKeybindingService(
        ctx,
        options.keybindingService,
      );
      leafController = createLeaf({
        leafId: ctx.leaf.id,
        initialTab: tabFromLeafState(ctx.leaf),
        services,
        keybindingService,
        leaf: ctx.leaf,
        registerViewStateProvider: ctx.registerViewStateProvider,
      });
      leafController.mountInto(containerEl);
    },
    updateState(state: unknown): void {
      if (disposed || !leafController || !leaf) return;
      leafController.updateTab(tabFromLeafState(leaf, state));
    },
    onShow(): void {
      if (disposed || !leafController) return;
      leafController.onShow();
    },
    onHide(): void {
      if (disposed || !leafController) return;
      leafController.onHide();
    },
    getViewState(): unknown {
      return leafController?.getViewState() ?? null;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      const current = leafController;
      leafController = null;
      leaf = null;
      current?.dispose();
    },
  };
}

/** `ViewFactory` registered for the `"markdown"` view type on `app.views`. */
export function createMarkdownEditorView(
  _ctx: ViewMountContext,
  options: MarkdownEditorViewOptions = {},
): BasaltView {
  return createMarkdownEditorBasaltView(options);
}
