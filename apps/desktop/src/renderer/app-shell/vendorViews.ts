import type {
  BasaltView,
  BasaltViewDescriptor,
  ViewMountContext,
} from "@workspace/app-api";
import { LEAF_EXTENSIONS } from "@workspace/utils/pure";
import type {
  VendorViewProps,
  VendorViewType,
} from "../shared/components/VendorViewProps";
import type { OverlayHost } from "./overlayHost";
import {
  createVendorViewContext,
  tabInfoFromLeafHandle,
  type VendorContextHostServices,
} from "./vendorContext";
import type { VendorEscapeRoot, VendorLeafMountOptions } from "./vendorEscapeRoot";

export type VendorEscapeRootLoader = () => Promise<VendorEscapeRoot>;

export type VendorIslandLoader = () => Promise<VendorLeafMountOptions["Component"]>;

export interface CreateVendorBasaltViewOptions {
  readonly type: VendorViewType;
  readonly getEscapeRoot: VendorEscapeRootLoader;
  readonly loadComponent: VendorIslandLoader;
  readonly overlayHost?: OverlayHost;
  readonly hostServices?: VendorContextHostServices;
}

/**
 * Create a native `BasaltView` adapter that lazily loads and mounts a
 * quarantined React vendor island (`canvas` or `drawing`) into the single
 * shared host escape root with a stable per-leaf host element.
 */
export function createVendorBasaltView(
  options: CreateVendorBasaltViewOptions,
): BasaltView {
  let escapeRoot: VendorEscapeRoot | null = null;
  let leafId = "";
  let mountedCtx: ViewMountContext | null = null;
  let currentProps: VendorViewProps | null = null;
  let visible = true;
  let mountGeneration = 0;
  let disposed = false;
  const openOverlayIds = new Set<string>();

  const syncOverlayState = (
    overlayId: string,
    open: boolean,
    onEscape?: () => void,
  ): void => {
    const host = options.overlayHost;
    if (!host || !leafId) return;
    const scopedId = `vendor:${leafId}:${overlayId}`;
    if (open && visible && !disposed) {
      openOverlayIds.add(scopedId);
      host.openOverlay({
        id: scopedId,
        kind: "plugin-modal",
        onEscape,
      });
      return;
    }
    openOverlayIds.delete(scopedId);
    host.closeOverlay(scopedId);
  };

  const clearLeafOverlays = (): void => {
    const host = options.overlayHost;
    if (!host) {
      openOverlayIds.clear();
      return;
    }
    for (const id of openOverlayIds) {
      // Hide/dispose cleanup closes without pulling focus into a hidden leaf.
      host.closeOverlay(id, { restoreFocus: false });
    }
    openOverlayIds.clear();
  };

  return {
    type: options.type,
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      if (disposed) return;
      mountedCtx = ctx;
      leafId = ctx.leaf.id;
      const viewContext = createVendorViewContext(ctx, options.hostServices);
      const nextProps: VendorViewProps = {
        tab: tabInfoFromLeafHandle(ctx.leaf),
        leafId: ctx.leaf.id,
        leaf: ctx.leaf,
        app: ctx.app,
        viewContext,
        isVisible: visible,
        onOverlayStateChange: syncOverlayState,
      };
      currentProps = nextProps;

      if (escapeRoot?.getLeafHostEl(leafId)) {
        escapeRoot.updateLeaf(leafId, {
          containerEl,
          props: nextProps,
          visible,
        });
        return;
      }

      const gen = ++mountGeneration;
      void Promise.all([options.getEscapeRoot(), options.loadComponent()]).then(
        ([root, Component]) => {
          if (disposed || gen !== mountGeneration || !currentProps) return;
          escapeRoot = root;
          root.mountLeaf({
            leafId,
            viewType: options.type,
            containerEl,
            Component,
            props: currentProps,
            visible,
          });
        },
        (error: unknown) => {
          if (disposed || gen !== mountGeneration) return;
          console.error(
            `[VendorView] failed to load ${options.type} island:`,
            error,
          );
        },
      );
    },
    updateState(state: unknown): void {
      if (disposed || !mountedCtx || !currentProps) return;
      const nextProps: VendorViewProps = {
        ...currentProps,
        tab: tabInfoFromLeafHandle(mountedCtx.leaf, state),
      };
      currentProps = nextProps;
      escapeRoot?.updateLeaf(leafId, { props: nextProps });
    },
    onShow(): void {
      if (disposed) return;
      visible = true;
      if (currentProps) {
        currentProps = { ...currentProps, isVisible: true };
      }
      escapeRoot?.setLeafVisible(leafId, true);
    },
    onHide(): void {
      if (disposed) return;
      visible = false;
      if (currentProps) {
        currentProps = { ...currentProps, isVisible: false };
      }
      clearLeafOverlays();
      escapeRoot?.setLeafVisible(leafId, false);
    },
    getViewState(): unknown {
      return leafId ? mountedCtx?.app.viewStates.harvest(leafId) : undefined;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      mountGeneration += 1;
      clearLeafOverlays();
      if (escapeRoot && leafId) {
        escapeRoot.unmountLeaf(leafId);
      }
      escapeRoot = null;
      mountedCtx = null;
      currentProps = null;
    },
  };
}

export interface SharedVendorHostOptions {
  readonly getEscapeRoot: VendorEscapeRootLoader;
  readonly overlayHost?: OverlayHost;
  readonly hostServices?: VendorContextHostServices;
  readonly loadCanvas?: VendorIslandLoader;
  readonly loadDrawing?: VendorIslandLoader;
}

const defaultLoadCanvas: VendorIslandLoader = () =>
  import("../features/canvas").then(
    (m) => m.CanvasView as unknown as VendorLeafMountOptions["Component"],
  );

const defaultLoadDrawing: VendorIslandLoader = () =>
  import("../features/drawing").then(
    (m) => m.DrawingView as unknown as VendorLeafMountOptions["Component"],
  );

export function createCanvasVendorView(
  options: SharedVendorHostOptions,
): BasaltView {
  return createVendorBasaltView({
    type: "canvas",
    getEscapeRoot: options.getEscapeRoot,
    loadComponent: options.loadCanvas ?? defaultLoadCanvas,
    overlayHost: options.overlayHost,
    hostServices: options.hostServices,
  });
}

export function createDrawingVendorView(
  options: SharedVendorHostOptions,
): BasaltView {
  return createVendorBasaltView({
    type: "drawing",
    getEscapeRoot: options.getEscapeRoot,
    loadComponent: options.loadDrawing ?? defaultLoadDrawing,
    overlayHost: options.overlayHost,
    hostServices: options.hostServices,
  });
}

/**
 * Pure native `BasaltViewDescriptor` factories for quarantined Canvas and
 * Drawing vendor islands. Registration stays owned by the Stage 4 gate (#647).
 */
export function createVendorViewDescriptors(
  options: SharedVendorHostOptions,
): readonly BasaltViewDescriptor[] {
  return [
    {
      type: "canvas",
      glyph: "layout-dashboard",
      name: "Canvas",
      placement: "both",
      extensions: [...LEAF_EXTENSIONS.canvas],
      dataMode: "text",
      canRename: true,
      createView: () => createCanvasVendorView(options),
    },
    {
      type: "drawing",
      glyph: "pencil",
      name: "Drawing",
      placement: "both",
      extensions: [...LEAF_EXTENSIONS.drawing],
      dataMode: "text",
      canRename: true,
      createView: () => createDrawingVendorView(options),
    },
  ];
}
