/**
 * `workspace_chrome` — geometry of the workspace regions and their headers.
 *
 * The layout contract is DOM, not store state: which header owns the edge
 * toggle, what order the tab-header slots sit in, and the measured widths that
 * the recovered Obsidian metrics expect. Reading it here means a layout
 * regression is one tool call instead of a screenshot and a CDP script.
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
  const explicit = el.getAttribute("data-header-slot");
  if (explicit) return explicit;
  const control = el.getAttribute("data-workspace-control");
  if (control) return control;
  if (el.hasAttribute("data-caption-inset")) return "caption-inset";
  if (el.hasAttribute("data-tab-id") || el.hasAttribute("data-dock-tab-id")) {
    return "tab";
  }
  return el.tagName.toLowerCase();
}

export function workspaceChrome(): unknown {
  const workspace = document.querySelector<HTMLElement>(
    "[data-basalt-workspace-frame]",
  );
  const ribbon = document.querySelector<HTMLElement>(".sat-ribbon");
  const root = document.querySelector<HTMLElement>(
    ".workspace-split.mod-root",
  );
  const ribbonBody = ribbon?.lastElementChild ?? null;
  const ribbonItems = ribbonBody
    ? Array.from(ribbonBody.querySelectorAll("button")).map((el) => box(el))
    : [];
  const dockPanels = Array.from(
    document.querySelectorAll<HTMLElement>("[data-dock-panel]"),
  ).map((el) => ({
    side: el.getAttribute("data-dock-panel"),
    box: box(el),
    width: Math.round(el.getBoundingClientRect().width),
  }));

  const headers = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[role="tablist"], [data-dock-group-id]',
    ),
  ).map((el) => {
    const style = getComputedStyle(el);
    return {
      kind: el.hasAttribute("data-dock-group-id") ? "dock" : "pane",
      box: box(el),
      group: el.getAttribute("data-dock-group-id"),
      height: Math.round(el.getBoundingClientRect().height),
      paddingLeft: px(style.paddingLeft),
      paddingRight: px(style.paddingRight),
      borderBottom: style.borderBottomWidth,
      slots: Array.from(el.children).map(slotOf),
    };
  });

  const toggles = Array.from(
    document.querySelectorAll<HTMLElement>("[data-workspace-control]"),
  ).map((el) => ({
    side: el.getAttribute("data-workspace-control"),
    host: el.closest("[data-dock-group-id]")
      ? "dock"
      : el.closest('[role="tablist"]')
        ? "pane"
        : el.closest("[data-basalt-workspace-frame]")
          ? "frame"
          : "other",
    label: el.getAttribute("aria-label"),
    box: box(el),
  }));

  const paneHeader = document.querySelector<HTMLElement>('[role="tablist"]');
  const strip = paneHeader?.querySelector<HTMLElement>(
    '[data-header-slot="strip"]',
  );
  const newTab = paneHeader?.querySelector<HTMLElement>(
    '[data-header-slot="new-tab"]',
  );
  const firstTab = paneHeader?.querySelector<HTMLElement>("[data-tab-id]");
  const activeDockTab = document.querySelector<HTMLElement>(
    '[data-dock-tab-id][aria-current="true"]',
  );
  const vaultProfile = document.querySelector<HTMLElement>("[data-vault-profile]");
  const vaultSwitcher = vaultProfile?.querySelector<HTMLElement>("button");
  const tabStyle = firstTab ? getComputedStyle(firstTab) : null;
  const titleRow = document.querySelector<HTMLElement>(
    "[data-basalt-leaf-title-row]",
  );
  const titleEl = titleRow?.querySelector<HTMLElement>(
    "[data-basalt-leaf-title]",
  );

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
    docks: dockPanels,
    headers,
    toggles,
    toggleCount: document.querySelectorAll("[data-workspace-control]").length,
    header: {
      strip: box(strip ?? null),
      row: box(strip?.firstElementChild ?? null),
      newTab: box(newTab ?? null),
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
