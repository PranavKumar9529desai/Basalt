import {
  Component,
  Fragment,
  Suspense,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import ReactDOM, { type Root } from "react-dom/client";
import type { VendorViewProps } from "../shared/components/VendorViewProps";

export interface VendorLeafMountOptions {
  readonly leafId: string;
  readonly viewType: string;
  readonly containerEl: HTMLElement;
  readonly Component: ComponentType<VendorViewProps>;
  readonly props: VendorViewProps;
  readonly visible?: boolean;
}

export interface VendorEscapeRoot {
  readonly rootEl: HTMLElement;
  readonly overlayEl: HTMLElement;
  mountLeaf(options: VendorLeafMountOptions): HTMLElement;
  updateLeaf(
    leafId: string,
    patch: {
      readonly props?: Partial<VendorViewProps>;
      readonly visible?: boolean;
      readonly containerEl?: HTMLElement;
    },
  ): void;
  setLeafVisible(leafId: string, visible: boolean): void;
  unmountLeaf(leafId: string): void;
  getLeafHostEl(leafId: string): HTMLElement | null;
  getMountedLeafIds(): string[];
  dispose(): void;
}

interface VendorLeafEntry {
  readonly leafId: string;
  readonly viewType: string;
  readonly hostEl: HTMLDivElement;
  readonly Component: ComponentType<VendorViewProps>;
  props: VendorViewProps;
  visible: boolean;
}

interface VendorLeafErrorBoundaryProps {
  readonly leafId: string;
  readonly children: ReactNode;
}

interface VendorLeafErrorBoundaryState {
  readonly error: Error | null;
}

/** Keep one failing vendor island from unmounting the shared React root. */
class VendorLeafErrorBoundary extends Component<
  VendorLeafErrorBoundaryProps,
  VendorLeafErrorBoundaryState
> {
  state: VendorLeafErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): VendorLeafErrorBoundaryState {
    return {
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(
      `[VendorEscapeRoot:leaf=${this.props.leafId}] leaf render failed:`,
      error,
      info.componentStack,
    );
  }

  render(): ReactNode {
    const { error } = this.state;
    if (error) {
      return (
        <div
          data-vendor-leaf-error={this.props.leafId}
          role="alert"
          className="flex h-full min-h-0 w-full flex-col items-center justify-center gap-2 p-4 text-center sat-type-compact text-[var(--sat-text-muted)]"
        >
          <div className="font-medium text-[var(--sat-text-primary)]">
            This view failed to render.
          </div>
          <div className="max-w-full break-words font-mono">
            {error.message}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function createLeafHostElement(leafId: string, viewType: string): HTMLDivElement {
  const hostEl = document.createElement("div");
  hostEl.dataset.vendorLeafId = leafId;
  hostEl.dataset.vendorViewType = viewType;
  hostEl.dataset.vendorVisible = "true";
  hostEl.className = "flex h-full min-h-0 w-full flex-col";
  return hostEl;
}

function applyVisibility(entry: VendorLeafEntry, visible: boolean): void {
  entry.visible = visible;
  entry.hostEl.dataset.vendorVisible = visible ? "true" : "false";
  entry.hostEl.hidden = !visible;
}

export interface CreateVendorEscapeRootOptions {
  readonly rootEl: HTMLElement;
  readonly overlayEl?: HTMLElement;
  readonly createRoot?: (container: HTMLElement) => Root;
}

/**
 * Single host-owned React escape root shared by all quarantined vendor islands
 * (`canvas`, `drawing`).
 *
 * Each open leaf gets one stable `hostEl` DOM node keyed by `leafId`. Moving a
 * leaf to another pane reparents `hostEl` imperatively without changing the
 * React portal target or key, keeping scene state alive across moves, hides,
 * and concurrent open leaves. Overlays render into `overlayEl` outside
 * `.workspace-leaf` containment.
 */
export function createVendorEscapeRoot(
  options: CreateVendorEscapeRootOptions,
): VendorEscapeRoot {
  const rootFactory =
    options.createRoot ??
    ((container: HTMLElement) =>
      ReactDOM.createRoot(container, {
        onCaughtError: (err, info) => {
          console.error("[VendorEscapeRoot:caught]", err, info.componentStack);
        },
        onUncaughtError: (err, info) => {
          console.error("[VendorEscapeRoot:uncaught]", err, info.componentStack);
        },
      }));

  const ownsOverlayEl = options.overlayEl === undefined;
  const overlayEl = options.overlayEl ?? document.createElement("div");
  if (ownsOverlayEl) {
    overlayEl.dataset.vendorOverlayRoot = "";
    overlayEl.className =
      "pointer-events-none fixed inset-0 z-50 flex flex-col";
    if (options.rootEl.parentElement) {
      options.rootEl.parentElement.appendChild(overlayEl);
    } else {
      options.rootEl.appendChild(overlayEl);
    }
  }

  const root = rootFactory(options.rootEl);
  const entries = new Map<string, VendorLeafEntry>();
  let disposed = false;

  const commit = (): void => {
    if (disposed) return;
    const nodes = [...entries.values()].map((entry) => {
      const LeafComponent = entry.Component;
      return (
        <Fragment key={entry.leafId}>
          {createPortal(
            <VendorLeafErrorBoundary
              key={`${entry.leafId}:${entry.viewType}`}
              leafId={entry.leafId}
            >
              <Suspense fallback={null}>
                <LeafComponent
                  {...entry.props}
                  overlayHostEl={entry.props.overlayHostEl ?? overlayEl}
                  isVisible={entry.visible}
                />
              </Suspense>
            </VendorLeafErrorBoundary>,
            entry.hostEl,
            entry.leafId,
          )}
        </Fragment>
      );
    });
    root.render(<>{nodes}</>);
  };

  return {
    rootEl: options.rootEl,
    overlayEl,
    mountLeaf(mountOptions: VendorLeafMountOptions): HTMLElement {
      if (disposed) {
        return createLeafHostElement(mountOptions.leafId, mountOptions.viewType);
      }
      const existing = entries.get(mountOptions.leafId);
      if (existing && existing.viewType === mountOptions.viewType) {
        existing.props = {
          ...mountOptions.props,
          overlayHostEl: mountOptions.props.overlayHostEl ?? overlayEl,
        };
        applyVisibility(existing, mountOptions.visible ?? true);
        if (existing.hostEl.parentElement !== mountOptions.containerEl) {
          mountOptions.containerEl.appendChild(existing.hostEl);
        }
        commit();
        return existing.hostEl;
      }

      if (existing) {
        existing.hostEl.remove();
        entries.delete(mountOptions.leafId);
      }

      const hostEl = createLeafHostElement(
        mountOptions.leafId,
        mountOptions.viewType,
      );
      const entry: VendorLeafEntry = {
        leafId: mountOptions.leafId,
        viewType: mountOptions.viewType,
        hostEl,
        Component: mountOptions.Component,
        props: {
          ...mountOptions.props,
          overlayHostEl: mountOptions.props.overlayHostEl ?? overlayEl,
        },
        visible: mountOptions.visible ?? true,
      };
      applyVisibility(entry, entry.visible);
      mountOptions.containerEl.appendChild(hostEl);
      entries.set(mountOptions.leafId, entry);
      commit();
      return hostEl;
    },
    updateLeaf(leafId, patch): void {
      if (disposed) return;
      const entry = entries.get(leafId);
      if (!entry) return;
      if (patch.props) {
        entry.props = {
          ...entry.props,
          ...patch.props,
          overlayHostEl:
            patch.props.overlayHostEl ?? entry.props.overlayHostEl ?? overlayEl,
        };
      }
      if (patch.visible !== undefined) {
        applyVisibility(entry, patch.visible);
      }
      if (patch.containerEl && entry.hostEl.parentElement !== patch.containerEl) {
        patch.containerEl.appendChild(entry.hostEl);
      }
      commit();
    },
    setLeafVisible(leafId, visible): void {
      if (disposed) return;
      const entry = entries.get(leafId);
      if (!entry || entry.visible === visible) return;
      applyVisibility(entry, visible);
      commit();
    },
    unmountLeaf(leafId): void {
      if (disposed) return;
      const entry = entries.get(leafId);
      if (!entry) return;
      entries.delete(leafId);
      entry.hostEl.remove();
      commit();
    },
    getLeafHostEl(leafId): HTMLElement | null {
      return entries.get(leafId)?.hostEl ?? null;
    },
    getMountedLeafIds(): string[] {
      return [...entries.keys()];
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const entry of entries.values()) {
        entry.hostEl.remove();
      }
      entries.clear();
      root.unmount();
      if (ownsOverlayEl) {
        overlayEl.remove();
      }
    },
  };
}
