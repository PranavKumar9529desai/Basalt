/**
 * Native `BasaltView` for the `"settings"` workspace tab (ADR-030 / ADR-0151).
 *
 * A centered floating two-column composition on a `--sat-surface-1` canvas at
 * ≥720px container width; below that the left nav collapses into a compact top
 * bar with a section selector + search field. `activeSection` is leaf-local
 * view state persisted through `getViewState()`/`updateState()` and the
 * workspace snapshot.
 */
import type {
  BasaltView,
  HostUpdateController,
  ViewMountContext,
} from "@workspace/app-api";
import type { KeybindingService } from "@workspace/keybindings/pure";
import type { EndpointTables } from "@workspace/platform";
import { DisposableStore } from "@workspace/utils/pure";
import type { SettingsRegistry } from "../lib/registry";
import type { SettingsDataStore } from "../lib/settings-data";
import {
  createSettingsViewController,
  type SettingsViewController,
} from "../lib/settingsViewState";
import { mountSettingsContent } from "./SettingsContent.native";
import { mountSettingsNav } from "./SettingsNav.native";
import { mountSettingsTopBar } from "./SettingsTopBar.native";

const NARROW_BREAKPOINT_PX = 720;
const DEFAULT_WIDTH_PX = 1024;

type SettingsLayoutMode = "wide" | "narrow";

export interface SettingsViewHost {
  readonly settingsRegistry: SettingsRegistry;
  readonly settingsData: SettingsDataStore;
}

export interface CreateSettingsBasaltViewOptions {
  readonly host?: SettingsViewHost;
  readonly presentation?: SettingsViewHost;
  readonly registry?: SettingsRegistry;
  readonly settingsData?: SettingsDataStore;
  readonly keymap?: KeybindingService;
  readonly getEndpoints?: () => EndpointTables | null;
  readonly updates?: HostUpdateController;
}

interface SettingsMountHandle {
  readonly root: HTMLElement;
  readonly controller: SettingsViewController;
  syncLayout(): void;
  dispose(): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

function readActiveSection(state: unknown): string | undefined {
  if (!isRecord(state)) return undefined;
  const direct = state.activeSection;
  if (typeof direct === "string" && direct.length > 0) return direct;
  const viewState = state.viewState;
  if (isRecord(viewState)) {
    const section = viewState.activeSection;
    if (typeof section === "string" && section.length > 0) return section;
  }
  return isRecord(state.state) ? readActiveSection(state.state) : undefined;
}

function resolveWidth(root: HTMLElement, containerEl: HTMLElement): number {
  const rootRect = root.getBoundingClientRect();
  if (rootRect.width > 0) return rootRect.width;
  if (root.clientWidth > 0) return root.clientWidth;
  const hostRect = containerEl.getBoundingClientRect();
  if (hostRect.width > 0) return hostRect.width;
  if (containerEl.clientWidth > 0) return containerEl.clientWidth;
  return typeof window !== "undefined" && window.innerWidth > 0
    ? window.innerWidth
    : DEFAULT_WIDTH_PX;
}

export function createSettingsBasaltView(
  options: CreateSettingsBasaltViewOptions,
): BasaltView {
  const host = options.host ?? options.presentation;
  const registry = options.registry ?? host?.settingsRegistry;
  const settingsData = options.settingsData ?? host?.settingsData;
  if (!registry || !settingsData) {
    throw new Error(
      "Settings view requires the host settings registry and settings data projection.",
    );
  }

  let handle: SettingsMountHandle | null = null;

  return {
    type: "settings",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      const disposables = new DisposableStore();
      const keymap =
        options.keymap ??
        ((ctx.app as { keymap?: KeybindingService }).keymap ?? undefined);
      const getEndpoints = options.getEndpoints ?? (() => ctx.app.endpoints);
      const updates = options.updates ?? ctx.app.updates;

      const root = document.createElement("div");
      root.setAttribute("data-basalt-settings", "");
      root.className =
        "relative flex h-full w-full flex-col overflow-hidden bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)]";

      const wideShell = document.createElement("div");
      wideShell.className =
        "mx-auto flex h-full w-full max-w-[1040px] gap-6 px-4";
      const wideNavSlot = document.createElement("div");
      wideNavSlot.className = "flex h-full shrink-0 flex-col";
      const wideContentSlot = document.createElement("div");
      wideContentSlot.className = "flex h-full min-h-0 min-w-0 flex-1 flex-col";
      wideShell.append(wideNavSlot, wideContentSlot);

      const narrowShell = document.createElement("div");
      narrowShell.className = "flex h-full w-full flex-col";
      const narrowTopbarSlot = document.createElement("div");
      narrowTopbarSlot.className = "shrink-0";
      const narrowContentSlot = document.createElement("div");
      narrowContentSlot.className = "flex min-h-0 flex-1 flex-col";
      narrowShell.append(narrowTopbarSlot, narrowContentSlot);

      root.append(wideShell, narrowShell);
      containerEl.replaceChildren(root);

      let navHandle: { destroy(): void } | null = null;
      let topbarHandle: { destroy(): void } | null = null;
      let contentHandle: { element: HTMLElement; destroy(): void } | null = null;
      let layoutMode: SettingsLayoutMode | null = null;
      let activeSlot: HTMLElement = wideContentSlot;
      let persistentReady = false;

      const persistActiveSection = (sectionId: string): void => {
        if (!persistentReady) return;
        const currentViewState = isRecord(ctx.leaf.state.viewState)
          ? ctx.leaf.state.viewState
          : {};
        ctx.leaf.setViewState(
          {
            state: {
              ...ctx.leaf.state,
              viewState: { ...currentViewState, activeSection: sectionId },
            },
          },
          { pushHistory: false },
        );
      };

      const initialSection = readActiveSection(ctx.leaf.state);
      const viewController = createSettingsViewController({
        registry,
        settingsData,
        initialSection,
        onChange: (sectionId) => persistActiveSection(sectionId),
      });

      const teardownNav = () => {
        navHandle?.destroy();
        navHandle = null;
      };
      const teardownTopbar = () => {
        topbarHandle?.destroy();
        topbarHandle = null;
      };

      const applyLayout = (next: SettingsLayoutMode): void => {
        if (next === layoutMode) return;
        layoutMode = next;
        root.dataset.settingsLayout = next;
        if (next === "wide") {
          teardownTopbar();
          narrowShell.hidden = true;
          wideShell.hidden = false;
          activeSlot = wideContentSlot;
          navHandle = mountSettingsNav(wideNavSlot, {
            controller: viewController,
            settingsData,
            registry,
            autoFocusSearch: false,
          });
        } else {
          teardownNav();
          wideShell.hidden = true;
          narrowShell.hidden = false;
          activeSlot = narrowContentSlot;
          topbarHandle = mountSettingsTopBar(narrowTopbarSlot, {
            controller: viewController,
            container: root,
          });
        }
        if (contentHandle) activeSlot.appendChild(contentHandle.element);
      };

      const syncLayout = (): void => {
        const width = resolveWidth(root, containerEl);
        applyLayout(width < NARROW_BREAKPOINT_PX ? "narrow" : "wide");
      };

      // Resolve the initial layout before mounting navigation/content so only
      // one search field exists in the DOM at a time.
      const initialMode: SettingsLayoutMode =
        resolveWidth(root, containerEl) < NARROW_BREAKPOINT_PX
          ? "narrow"
          : "wide";
      layoutMode = initialMode;
      root.dataset.settingsLayout = initialMode;
      wideShell.hidden = initialMode !== "wide";
      narrowShell.hidden = initialMode !== "narrow";
      activeSlot = initialMode === "wide" ? wideContentSlot : narrowContentSlot;
      if (initialMode === "wide") {
        navHandle = mountSettingsNav(wideNavSlot, {
          controller: viewController,
          settingsData,
          registry,
          autoFocusSearch: false,
        });
      } else {
        topbarHandle = mountSettingsTopBar(narrowTopbarSlot, {
          controller: viewController,
          container: root,
        });
      }

      contentHandle = mountSettingsContent(activeSlot, {
        keymap,
        container: root,
        getEndpoints,
        updates,
        controller: viewController,
        settingsData,
        registry,
      });

      persistentReady = true;
      const resolvedInitial = viewController.activeSection.peek();
      if (
        resolvedInitial !== (initialSection ?? "general")
      ) {
        persistActiveSection(resolvedInitial);
      }

      if (typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver((entries) => {
          const width = entries[0]?.contentRect.width ?? 0;
          if (width > 0) {
            applyLayout(width < NARROW_BREAKPOINT_PX ? "narrow" : "wide");
          } else {
            syncLayout();
          }
        });
        observer.observe(root);
        disposables.add(() => observer.disconnect());
      }
      if (typeof window !== "undefined") {
        disposables.addEventListener(window, "resize", syncLayout);
      }

      handle = {
        root,
        controller: viewController,
        syncLayout,
        dispose(): void {
          persistentReady = false;
          teardownNav();
          teardownTopbar();
          contentHandle?.destroy();
          contentHandle = null;
          viewController.dispose();
          disposables.dispose();
          root.remove();
        },
      };
    },
    updateState(state: unknown): void {
      if (!handle) return;
      const nextSection = readActiveSection(state);
      if (
        nextSection !== undefined &&
        nextSection !== handle.controller.activeSection.peek()
      ) {
        handle.controller.setActiveSection(nextSection);
      }
    },
    onShow(): void {
      handle?.syncLayout();
    },
    getViewState(): unknown {
      if (!handle) return { activeSection: "general" };
      return { activeSection: handle.controller.activeSection.peek() };
    },
    dispose(): void {
      handle?.dispose();
      handle = null;
    },
  };
}
