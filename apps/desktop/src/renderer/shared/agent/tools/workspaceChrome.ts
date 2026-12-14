/**
 * `workspace_chrome` — geometry of the workspace regions and their headers.
 *
 * The layout contract is DOM, not store state: which header owns the edge
 * toggle, what order the tab-header slots sit in, and the measured widths that
 * the recovered Obsidian metrics expect. Reading it here means a layout
 * regression is one tool call instead of a screenshot and a CDP script.
 *
 * Selectors target the real imperative Workspace DOM (ADR-0139):
 * `.workspace-ribbon`, `.workspace-tab-header-container`,
 * `.workspace-tab-header`, `.workspace-split.mod-sidedock`, `.view-header`.
 */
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
  if (el.classList.contains("workspace-tab-overflow-button")) return "overflow";
  if (el.hasAttribute("data-caption-inset")) return "caption-inset";
  return el.tagName.toLowerCase();
}

export function workspaceChrome(): unknown {
  const workspace = document.querySelector<HTMLElement>(
    "[data-basalt-workspace-frame]",
  );
  const ribbon =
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
  const leaves = Array.from(
    document.querySelectorAll<HTMLElement>(".workspace-leaf[data-leaf-id]"),
  ).map((el) => ({
    leafId: el.dataset.leafId ?? null,
    side: el.closest(".mod-sidedock.mod-left-split")
      ? "left"
      : el.closest(".mod-sidedock.mod-right-split")
        ? "right"
        : "main",
    active: el.classList.contains("mod-active"),
    hidden: el.hidden,
    box: box(el),
  }));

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
    };
  });

  const toggles = Array.from(
    document.querySelectorAll<HTMLElement>(
      "[data-workspace-control^='dock-']",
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
  const firstTab = paneHeader?.querySelector<HTMLElement>(
    ".workspace-tab-header",
  );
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

  return {
    workspace: box(workspace),
    ribbon: ribbon
      ? {
          ...box(ribbon),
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
      ? { box: box(vaultProfile), switcher: box(vaultSwitcher ?? null) }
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
