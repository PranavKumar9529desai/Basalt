import { isMacPlatformAttr, type DockToggleControl } from "./WorkspaceRibbon";
import type { Workspace } from "./Workspace";
import type { WorkspaceTabs } from "./WorkspaceTabs";
import { topRightTabsIn, topRowTabsIn } from "./workspaceLayout";

/** Owns the frameless chrome pass and its reparented right-dock toggle. */
export class WorkspaceFrameChrome {
  private rightToggleOwner: WorkspaceTabs | null = null;
  private captionInsetOwnerEl: HTMLElement | null = null;

  constructor(
    private readonly workspace: Workspace,
    private readonly rightDockToggle: DockToggleControl,
  ) {}

  update(): void {
    const workspace = this.workspace;
    const leftOpen = !workspace.leftSplit.collapsed;
    const rightOpen = !workspace.rightSplit.collapsed;
    const classes = workspace.containerEl.classList;
    for (const [cls, open] of [
      ["is-left-sidedock-open", leftOpen],
      ["is-primary-sidedock-open", leftOpen],
      ["is-right-sidedock-open", rightOpen],
      ["is-secondary-sidedock-open", rightOpen],
    ] as const) {
      classes.toggle(cls, open);
    }
    workspace.leftRibbon.refreshDockState(workspace.leftSplit.collapsed);
    this.rightDockToggle.refresh(rightOpen);
    const topTabs: WorkspaceTabs[] = [];
    if (leftOpen) topRowTabsIn(workspace.leftSplit, topTabs);
    topRowTabsIn(workspace.rootSplit, topTabs);
    if (rightOpen) topRowTabsIn(workspace.rightSplit, topTabs);
    const firstTop = topTabs[0];
    const lastTop = topTabs[topTabs.length - 1];
    workspace.iterateTabs((tabs) => {
      const el = tabs.containerEl;
      el.classList.toggle("mod-top", topTabs.includes(tabs));
      el.classList.toggle("mod-top-left-space", tabs === firstTop);
      el.classList.toggle("mod-top-right-space", tabs === lastTop);
      return true;
    });
    const toggleOwner =
      (rightOpen && isMacPlatformAttr()
        ? topRightTabsIn(workspace.rightSplit)
        : null) ?? topRightTabsIn(workspace.rootSplit);
    if (this.rightToggleOwner !== toggleOwner) {
      this.rightToggleOwner?.setTrailingControl(null);
      this.rightToggleOwner = toggleOwner;
    }
    toggleOwner?.setTrailingControl(workspace.rightDockToggleEl);
    const captionEl = lastTop?.containerEl ?? null;
    if (this.captionInsetOwnerEl !== captionEl) {
      this.captionInsetOwnerEl?.classList.remove("mod-caption-inset");
      this.captionInsetOwnerEl = captionEl;
      captionEl?.classList.add("mod-caption-inset");
    }
  }
}
