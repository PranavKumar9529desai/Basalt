/**
 * `workspace_chrome` — geometry of the workspace regions and their headers.

 *
 * The layout contract is DOM, not store state: which header owns the edge
 * toggle, what order the tab-header slots sit in, and the measured widths that
 * the recovered Obsidian metrics expect. Reading it here means a layout
 * regression is one tool call instead of a screenshot and a CDP script.
 *
 * Selectors target the real imperative Workspace DOM (ADR-0139), aligned
 * to the Obsidian slots: `.workspace`, `.workspace-ribbon.side-dock-ribbon`,
 * `.workspace-tab-header-container-inner`, `.workspace-tab-header`,
 * `.sidebar-toggle-button`, `.workspace-split.mod-sidedock`, `.view-header`.
 * Basalt's `data-workspace-control`, `data-leaf-id`,
 * `data-basalt-workspace-frame`, and `data-vault-profile` markers stay intact.
 */
import { getAppRuntime } from "../../actions/appRuntimeRef";
import { workspaceGeometrySummary } from "./paneGeometry";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function px(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}

function box(el: Element | null): Box | null {
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}

/** A direct child's role in the header, independent of class churn. */
function slotOf(el: Element): string {
  if (el.classList.contains("workspace-tab-header-container-inner")) {
    return "tab";
  }
  if (el.classList.contains("sidebar-toggle-button")) return "sidebar-toggle";
  if (el.classList.contains("workspace-tab-overflow-button")) return "overflow";
  if (el.hasAttribute("data-caption-inset")) return "caption-inset";
  return el.tagName.toLowerCase();
}

export function workspaceChrome(): unknown {
  const frame = document.querySelector<HTMLElement>(
    "[data-basalt-workspace-frame]",
  );
  const workspace =
    document.querySelector<HTMLElement>(".workspace") ??
    frame;
  const ribbon =
    document.querySelector<HTMLElement>(
      ".workspace-ribbon.side-dock-ribbon.mod-primary",
    ) ??
    document.querySelector<HTMLElement>(".workspace-ribbon.mod-left") ??
    document.querySelector<HTMLElement>(".workspace-ribbon");
  const root = document.querySelector<HTMLElement>(".workspace-split.mod-root");
  const ribbonItems = ribbon
    ? Array.from(ribbon.querySelectorAll("button")).map((el) => box(el))
    : [];
  const sidedocks = Array.from(
    document.querySelectorAll<HTMLElement>(".workspace-split.mod-sidedock"),
  ).map((el) => ({
    side: el.classList.contains("mod-left-split")
      ? "left"
      : el.classList.contains("mod-right-split")
        ? "right"
        : null,
    collapsed: el.classList.contains("mod-collapsed"),
    box: box(el),
    width: Math.round(el.getBoundingClientRect().width),
  }));
  const runtimeWorkspace = getAppRuntime()?.workspace ?? null;
  const geometry = runtimeWorkspace
    ? workspaceGeometrySummary(runtimeWorkspace)
    : null;
  const paneById = new Map(
    (geometry?.panes ?? []).map((pane) => [pane.paneId, pane]),
  );
  const leaves = Array.from(
    document.querySelectorAll<HTMLElement>(".workspace-leaf[data-leaf-id]"),
  ).map((el) => {
    const leafId = el.dataset.leafId ?? null;
    const leaf = runtimeWorkspace && leafId
      ? runtimeWorkspace.getLeafById(leafId)
      : null;
    const paneId =
      leaf?.parent && "id" in leaf.parent
        ? ((leaf.parent as { id?: string }).id ?? null)
        : null;
    const pane = paneId ? paneById.get(paneId) : undefined;
    return {
      leafId,
      paneId,
      side: el.closest(".mod-sidedock.mod-left-split")
        ? "left"
        : el.closest(".mod-sidedock.mod-right-split")
          ? "right"
          : "main",
      active: el.classList.contains("mod-active"),
      hidden: el.hidden,
      box: box(el),
      x: pane?.x ?? 0,
      y: pane?.y ?? 0,
      width: pane?.width ?? 0,
      height: pane?.height ?? 0,
      ratio: pane?.ratio ?? 1,
    };
  });

  const headers = Array.from(
    document.querySelectorAll<HTMLElement>(".workspace-tab-header-container"),
  ).map((el) => {
    const style = getComputedStyle(el);
    const tabsEl = el.closest<HTMLElement>(".workspace-tabs");
    return {
      kind: el.closest(".mod-sidedock") ? "dock" : "pane",
      box: box(el),
      group: tabsEl?.dataset.workspaceItemId ?? null,
      height: Math.round(el.getBoundingClientRect().height),
      paddingLeft: px(style.paddingLeft),
      paddingRight: px(style.paddingRight),
      borderBottom: style.borderBottomWidth,
      slots: Array.from(el.children).map(slotOf),
      modTop: tabsEl?.classList.contains("mod-top") ?? false,
      modTopLeftSpace: tabsEl?.classList.contains("mod-top-left-space") ?? false,
      modTopRightSpace: tabsEl?.classList.contains("mod-top-right-space") ?? false,
      tabsClasses: tabsEl ? Array.from(tabsEl.classList) : [],
    };
  });

  const toggles = Array.from(
    document.querySelectorAll<HTMLElement>(
      ".sidebar-toggle-button, [data-workspace-control^='dock-']",
    ),
  ).map((el) => {
    const control = el.dataset.workspaceControl;
    const label = el.getAttribute("aria-label");
    const side =
      control === "dock-left" || label?.toLowerCase().includes("left")
        ? "left"
        : control === "dock-right" || label?.toLowerCase().includes("right")
          ? "right"
          : null;
    const host = el.closest(".workspace-ribbon")
      ? "ribbon"
      : el.closest(".mod-sidedock")
        ? "dock"
        : "pane";
    return {
      side,
      host,
      label,
      box: box(el),
      dockToggle: el.classList.contains("sidebar-toggle-button"),
      control: control ?? null,
    };
  });

  const paneHeader =
    document.querySelector<HTMLElement>(
      ".mod-root .workspace-tab-header-container",
    ) ?? document.querySelector<HTMLElement>(".workspace-tab-header-container");
  const strip = paneHeader;
  const overflowButton = paneHeader?.querySelector<HTMLElement>(
    ".workspace-tab-overflow-button",
  );
  const firstTab =
    paneHeader?.querySelector<HTMLElement>(
      ".workspace-tab-header-container-inner .workspace-tab-header",
    ) ?? paneHeader?.querySelector<HTMLElement>(".workspace-tab-header");
  const activeDockTab = document.querySelector<HTMLElement>(
    ".mod-sidedock .workspace-tab-header.mod-active",
  );
  const vaultProfile = document.querySelector<HTMLElement>(
    "[data-vault-profile]",
  );
  const vaultSwitcher = vaultProfile?.querySelector<HTMLElement>("button");
  const tabStyle = firstTab ? getComputedStyle(firstTab) : null;
  const titleRow =
    document.querySelector<HTMLElement>(
      ".workspace-leaf.mod-active .view-header",
    ) ?? document.querySelector<HTMLElement>(".view-header");
  const titleEl = titleRow?.querySelector<HTMLElement>(".view-header-title");

  const workspaceClasses = workspace ? Array.from(workspace.classList) : [];
  const hasClass = (cls: string) => workspaceClasses.includes(cls);

  return {
    workspace: box(workspace),
    frame: box(frame),
    workspaceClasses,
    frameless: {
      leftOpen: hasClass("is-left-sidedock-open"),
      primaryOpen: hasClass("is-primary-sidedock-open"),
      rightOpen: hasClass("is-right-sidedock-open"),
      secondaryOpen: hasClass("is-secondary-sidedock-open"),
    },
    ribbon: ribbon
      ? {
          ...box(ribbon),
          classes: Array.from(ribbon.classList),
          borderRightWidth: getComputedStyle(ribbon).borderRightWidth,
          bodyBorderRightWidth: getComputedStyle(
            ribbon.lastElementChild ?? ribbon,
          ).borderRightWidth,
          items: {
            count: ribbonItems.length,
            first: ribbonItems[0] ?? null,
            second: ribbonItems[1] ?? null,
          },
        }
      : null,
    rootSplit: box(root),
    docks: sidedocks,
    sidedocks,
    panes: geometry?.panes ?? [],
    splitOrientation: geometry?.splitOrientation ?? "single",
    splitRatio: geometry?.splitRatio ?? 1,
    leaves,
    headers,
    toggles,
    toggleCount: toggles.length,
    header: {
      strip: box(strip ?? null),
      row: box(strip?.firstElementChild ?? null),
      newTab: box(overflowButton ?? null),
    },
    tab: firstTab
      ? {
          box: box(firstTab),
          minWidth: tabStyle?.minWidth,
          maxWidth: tabStyle?.maxWidth,
          flex: tabStyle?.flex,
          width: tabStyle?.width,
        }
      : null,
    vault: vaultProfile
      ? {
          box: box(vaultProfile),
          switcher: box(vaultSwitcher ?? null),
          inLeftSidedock: vaultProfile.closest(".workspace-sidedock-vault-profile") !== null,
        }
      : null,
    dockTab: activeDockTab
      ? {
          box: box(activeDockTab),
          borderRadius: getComputedStyle(activeDockTab).borderRadius,
          background: getComputedStyle(activeDockTab).backgroundColor,
        }
      : null,
    title: titleRow
      ? {
          justifyContent: getComputedStyle(titleRow).justifyContent,
          row: box(titleRow),
          title: box(titleEl ?? null),
          textAlign: titleEl ? getComputedStyle(titleEl).textAlign : null,
        }
      : null,
  };
}
