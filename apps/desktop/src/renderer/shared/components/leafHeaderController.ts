/**
 * Native imperative DOM per-leaf `.view-header` bar (ADR-0149 / ADR-0151):
 * back/forward history controls, breadcrumbs & inline rename title,
 * reading/edit mode toggle, and `⋮` pane/leaf actions menu. Pure TypeScript
 * over vanilla primitives and `@workspace/icons` SVG glyphs.
 */
import { createIconSvg } from "@workspace/icons";
import {
  folderPathFromUri,
  isFolderUri,
  segmentsOf,
  stemOf,
} from "@workspace/utils/pure";
import {
  mountVanillaButton,
  mountVanillaMenu,
  mountVanillaTooltip,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaMenuEntry,
  type VanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import type { RenameResult } from "@workspace/app-api";
import { getVaultPresentation } from "../app/vaultPresentation";
import {
  type Workspace,
  type WorkspaceLeaf,
  WorkspaceSplit,
} from "../../features/workspace";
import { leafTabInfo, tabsOfLeaf } from "../actions/workspaceLeaves";
import {
  mountLeafHeaderTitle,
  type LeafHeaderBreadcrumb,
} from "./leafHeaderTitleController";

export interface MountLeafHeaderOptions {
  readonly leaf: WorkspaceLeaf;
  readonly workspace: Workspace;
  readonly headerKey?: string;
  readonly viewName?: string;
  readonly canRename: boolean;
  readonly canToggleMode?: boolean;
  readonly renameNote?: (
    tab: { id: string; path: string },
    newName: string,
  ) => Promise<RenameResult>;
  readonly onRevealFolder?: (relPath: string) => void;
}

export interface LeafHeaderHandle {
  readonly element: HTMLDivElement;
  update(next: Partial<MountLeafHeaderOptions>): void;
  destroy(): void;
}

const ACTION_BTN_CLASS =
  "inline-flex h-6 w-6 items-center justify-center rounded text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] focus-visible:bg-[var(--sat-surface-3)] disabled:opacity-40 disabled:pointer-events-none";

function icon(
  name:
    | "arrow-left"
    | "arrow-right"
    | "pen-line"
    | "book-open"
    | "dots-vertical"
    | "pencil"
    | "pin"
    | "copy"
    | "link"
    | "x",
  size = 14,
): SVGSVGElement | null {
  const el = createIconSvg(name, { size });
  el?.setAttribute("aria-hidden", "true");
  return el;
}

function computeHeaderTitle(
  leaf: WorkspaceLeaf,
  viewName: string | undefined,
): {
  breadcrumbs: LeafHeaderBreadcrumb[];
  nameStem: string;
  displayTitle: string;
  tab: ReturnType<typeof leafTabInfo>;
} {
  const tab = leafTabInfo(leaf);
  if (leaf.viewType === "graph" || tab.path === "view://graph") {
    return {
      tab,
      breadcrumbs: [],
      nameStem: "Graph view",
      displayTitle: "Graph view",
    };
  }
  if (!tab.path || tab.path.startsWith("view://")) {
    const name = viewName ?? tab.title ?? leaf.viewType;
    return { tab, breadcrumbs: [], nameStem: name, displayTitle: name };
  }
  if (isFolderUri(tab.path)) {
    const segments = segmentsOf(folderPathFromUri(tab.path));
    const folderSegments = segments.slice(0, -1);
    const crumbs = folderSegments.map((seg, idx) => ({
      name: seg,
      path: folderSegments.slice(0, idx + 1).join("/"),
    }));
    const folderName = segments[segments.length - 1] ?? "Vault";
    return {
      tab,
      breadcrumbs: crumbs,
      nameStem: folderName,
      displayTitle: segments.join(" / ") || "Vault",
    };
  }
  const segments = segmentsOf(tab.path);
  if (segments.length === 0) {
    return { tab, breadcrumbs: [], nameStem: tab.title, displayTitle: tab.title };
  }
  const folderSegments = segments.slice(0, -1);
  const crumbs = folderSegments.map((seg, idx) => ({
    name: seg,
    path: folderSegments.slice(0, idx + 1).join("/"),
  }));
  const lastPart = segments[segments.length - 1] ?? "";
  const stem = stemOf(lastPart) || lastPart;
  const fullDisplay =
    crumbs.length > 0
      ? `${crumbs.map((c) => c.name).join(" / ")} / ${stem}`
      : stem;
  return {
    tab,
    breadcrumbs: crumbs,
    nameStem: stem,
    displayTitle: fullDisplay,
  };
}

export function mountLeafHeader(
  options: MountLeafHeaderOptions,
): LeafHeaderHandle {
  let current: MountLeafHeaderOptions = { ...options };
  let menuOpen = false;
  let destroyed = false;

  const root = document.createElement("div");
  root.setAttribute("data-basalt-leaf-header", "");
  if (current.headerKey !== undefined) {
    root.setAttribute("data-header-key", current.headerKey);
  }
  root.className =
    "flex h-full w-full items-center gap-2 px-3 text-[var(--sat-text-primary)]";

  // History controls
  const historyWrap = document.createElement("div");
  historyWrap.className = "flex shrink-0 items-center gap-0.5";

  const backBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Navigate back",
    disabled: !current.leaf.canGoBack(),
    focusableWhenDisabled: true,
    className: ACTION_BTN_CLASS,
    onClick: () => {
      current.leaf.goBack();
    },
  });
  const backIcon = icon("arrow-left", 14);
  if (backIcon) backBtn.element.appendChild(backIcon);
  const backTip = mountVanillaTooltip({
    triggerEl: backBtn.element,
    text: "Navigate back",
    side: "bottom",
  });

  const forwardBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Navigate forward",
    disabled: !current.leaf.canGoForward(),
    focusableWhenDisabled: true,
    className: ACTION_BTN_CLASS,
    onClick: () => {
      current.leaf.goForward();
    },
  });
  const fwdIcon = icon("arrow-right", 14);
  if (fwdIcon) forwardBtn.element.appendChild(fwdIcon);
  const forwardTip = mountVanillaTooltip({
    triggerEl: forwardBtn.element,
    text: "Navigate forward",
    side: "bottom",
  });

  historyWrap.append(backBtn.element, forwardBtn.element);

  // Title / breadcrumbs
  const titleRow = document.createElement("div");
  titleRow.setAttribute("data-basalt-leaf-title-row", "");
  titleRow.className = "relative flex min-w-0 flex-1 items-center overflow-hidden";

  const initialTitle = computeHeaderTitle(current.leaf, current.viewName);
  const titleHandle = mountLeafHeaderTitle({
    tab: initialTitle.tab,
    breadcrumbs: initialTitle.breadcrumbs,
    nameStem: initialTitle.nameStem,
    displayTitle: initialTitle.displayTitle,
    canEdit: current.canRename && Boolean(current.renameNote),
    renameNote: current.renameNote,
    onRevealFolder: current.onRevealFolder,
    onConsumeRenameOnOpen: () => {
      if (current.leaf.state.renameOnOpen) {
        current.leaf.setViewState(
          { state: { ...current.leaf.state, renameOnOpen: false } },
          { pushHistory: false },
        );
      }
    },
  });
  titleRow.appendChild(titleHandle.element);

  // Trailing actions
  const trailing = document.createElement("div");
  trailing.className = "ml-auto flex shrink-0 items-center gap-1";

  let modeBtn: VanillaControl<VanillaButtonOptions> | null = null;
  let modeTip: VanillaTooltip | null = null;

  const currentViewMode = () =>
    current.leaf.state.viewMode === "reading" ? "reading" : "edit";

  const syncModeToggle = () => {
    if (!current.canToggleMode) {
      modeTip?.destroy();
      modeTip = null;
      modeBtn?.destroy();
      modeBtn = null;
      return;
    }
    const mode = currentViewMode();
    const label = mode === "reading" ? "Edit note" : "Reading view";
    const tipText =
      mode === "reading"
        ? "Edit note (Ctrl/Cmd+E)"
        : "Reading view (Ctrl/Cmd+E)";
    if (!modeBtn) {
      modeBtn = mountVanillaButton({
        type: "button",
        ariaLabel: label,
        className: ACTION_BTN_CLASS,
        onClick: () => {
          const nextMode = currentViewMode() === "reading" ? "edit" : "reading";
          current.leaf.setViewState(
            { state: { ...current.leaf.state, viewMode: nextMode } },
            { pushHistory: false },
          );
        },
      });
      modeTip = mountVanillaTooltip({
        triggerEl: modeBtn.element,
        text: tipText,
        side: "bottom",
      });
      trailing.insertBefore(modeBtn.element, trailing.firstChild);
    } else {
      modeBtn.update({ ariaLabel: label });
      modeTip?.update({ text: tipText });
    }
    const modeIcon = icon(mode === "reading" ? "pen-line" : "book-open", 14);
    if (modeIcon) modeBtn.element.replaceChildren(modeIcon);
    else modeBtn.element.replaceChildren();
  };

  const buildMenuItems = (): VanillaMenuEntry[] => {
    const { tab, displayTitle } = computeHeaderTitle(current.leaf, current.viewName);
    const hasMultiplePanes =
      current.workspace.rootSplit.children.length > 1 ||
      current.workspace.rootSplit.children.some(
        (child) => child instanceof WorkspaceSplit,
      );
    const items: VanillaMenuEntry[] = [];
    if (current.canRename) {
      items.push({
        value: "rename",
        label: "Rename note",
        icon: icon("pencil", 14),
      });
    }
    items.push({
      value: "toggle-pin",
      label: current.leaf.pinned ? "Unpin" : "Pin tab",
      icon: icon("pin", 14),
    });
    if (current.canRename && tab.path) {
      items.push({ kind: "separator" });
      items.push({
        value: "copy-path",
        label: "Copy path",
        icon: icon("copy", 14),
      });
      items.push({
        value: "copy-link",
        label: "Copy link",
        icon: icon("link", 14),
      });
    }
    items.push({ kind: "separator" });
    items.push({
      value: "close-tab",
      label: "Close tab",
      icon: icon("x", 14),
    });
    if (hasMultiplePanes) {
      items.push({
        value: "close-pane",
        label: "Close split pane",
        icon: icon("x", 14),
      });
    }
    void displayTitle;
    return items;
  };

  const menu = mountVanillaMenu({
    open: false,
    side: "bottom",
    align: "end",
    ariaLabel: "View actions",
    triggerClassName: ACTION_BTN_CLASS,
    items: buildMenuItems(),
    onOpenChange: (nextOpen) => {
      menuOpen = nextOpen;
      menu.update({
        open: nextOpen,
        ...(nextOpen ? { items: buildMenuItems() } : {}),
      });
    },
    onAction: (value) => {
      const { tab, displayTitle } = computeHeaderTitle(current.leaf, current.viewName);
      menuOpen = false;
      menu.setOpen(false);
      switch (value) {
        case "rename":
          getVaultPresentation().renameSignal.getState().request(current.leaf.id);
          break;
        case "toggle-pin":
          current.leaf.togglePinned();
          break;
        case "copy-path":
          void navigator.clipboard?.writeText(tab.path);
          break;
        case "copy-link":
          void navigator.clipboard?.writeText(`[${displayTitle}](${tab.path})`);
          break;
        case "close-tab":
          current.workspace.closeLeaf(current.leaf);
          break;
        case "close-pane": {
          const pane = tabsOfLeaf(current.leaf);
          if (pane) {
            for (const candidate of pane.leaves.slice()) {
              current.workspace.closeLeaf(candidate);
            }
          }
          break;
        }
      }
    },
  });
  const dotsIcon = icon("dots-vertical", 14);
  if (dotsIcon) menu.trigger!.appendChild(dotsIcon);
  trailing.appendChild(menu.trigger!);

  root.append(historyWrap, titleRow, trailing);
  syncModeToggle();

  const syncFromLeaf = () => {
    if (destroyed) return;
    if (current.headerKey !== undefined) {
      root.setAttribute("data-header-key", current.headerKey);
    } else {
      root.removeAttribute("data-header-key");
    }
    backBtn.update({ disabled: !current.leaf.canGoBack() });
    forwardBtn.update({ disabled: !current.leaf.canGoForward() });
    const nextTitle = computeHeaderTitle(current.leaf, current.viewName);
    titleHandle.update({
      tab: nextTitle.tab,
      breadcrumbs: nextTitle.breadcrumbs,
      nameStem: nextTitle.nameStem,
      displayTitle: nextTitle.displayTitle,
      canEdit: current.canRename && Boolean(current.renameNote),
      renameNote: current.renameNote,
      onRevealFolder: current.onRevealFolder,
    });
    syncModeToggle();
    if (menuOpen) {
      menu.update({ items: buildMenuItems() });
    }
  };

  let leafSub = current.leaf.onDidChangeState(syncFromLeaf);

  return {
    element: root,
    update(next) {
      const leafChanged = next.leaf !== undefined && next.leaf !== current.leaf;
      current = { ...current, ...next };
      if (leafChanged) {
        leafSub.dispose();
        leafSub = current.leaf.onDidChangeState(syncFromLeaf);
      }
      syncFromLeaf();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      leafSub.dispose();
      modeTip?.destroy();
      modeBtn?.destroy();
      menu.destroy();
      titleHandle.destroy();
      backTip.destroy();
      backBtn.destroy();
      forwardTip.destroy();
      forwardBtn.destroy();
      root.remove();
    },
  };
}
