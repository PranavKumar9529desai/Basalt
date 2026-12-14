import { dockToggleSvg } from "@workspace/ui/components/icons";
import { DisposableStore } from "@workspace/utils";
import { createDomElement } from "./WorkspaceItem";

export interface DockToggleControl {
  readonly el: HTMLButtonElement;
  refresh(expanded: boolean): void;
}

/**
 * Create a dock collapse/expand toggle with Obsidian's animated-bar panel
 * icon and `data-workspace-control` for DOM hit-testing and chrome telemetry.
 */
export function createDockToggleControl(options: {
  side: "left" | "right";
  className: string;
  initialExpanded: boolean;
  store: DisposableStore;
  onClick: () => void;
}): DockToggleControl {
  const el = createDomElement("button", options.className);
  el.type = "button";
  el.dataset.workspaceControl = `dock-${options.side}`;
  el.setAttribute("aria-label", `Toggle ${options.side} dock`);
  let currentExpanded: boolean | null = null;
  options.store.addEventListener(el, "click", () => options.onClick());
  const refresh = (expanded: boolean) => {
    el.setAttribute("aria-expanded", String(expanded));
    el.setAttribute("aria-pressed", String(expanded));
    if (options.side === "right") {
      el.classList.toggle("mod-active", expanded);
    }
    if (currentExpanded !== expanded || !el.firstElementChild) {
      currentExpanded = expanded;
      el.innerHTML = dockToggleSvg(options.side, expanded, 16);
    }
  };
  refresh(options.initialExpanded);
  return { el, refresh };
}

/** True when the host platform is macOS (caption-gutter decisions). */
export function isMacPlatformAttr(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement.getAttribute("data-platform") === "macos"
  );
}

export interface RibbonButtonOptions {
  id?: string;
  ariaLabel: string;
  text: string;
  iconSvg?: string;
  onClick: () => void;
}

export interface WorkspaceRibbonItem {
  id: string;
  iconSvg: string;
  label: string;
  onClick: () => void;
}

/**
 * Far-left quick-access bar (`.workspace-ribbon.mod-left`). Matches
 * Obsidian's header-band + vertical body seam split: the top 40px corner cell
 * hosts the left-dock toggle with a bottom border and no vertical divider; the
 * body below owns the right divider plus top/bottom action groups.
 */
export class WorkspaceRibbon {
  readonly containerEl: HTMLElement;
  readonly headerEl: HTMLElement;
  readonly bodyEl: HTMLElement;
  readonly topEl: HTMLElement;
  readonly bottomEl: HTMLElement;
  readonly leftDockToggleEl: HTMLButtonElement;
  onToggleLeftDock: (() => void) | null = null;

  private readonly store = new DisposableStore();
  private readonly leftDockToggle: DockToggleControl;
  private topStore = new DisposableStore();
  private bottomStore = new DisposableStore();
  private topItems: WorkspaceRibbonItem[] = [];
  private pluginItems: WorkspaceRibbonItem[] = [];
  private bottomItems: WorkspaceRibbonItem[] = [];
  private activeId: string | null = null;

  constructor() {
    this.containerEl = createDomElement("div", "workspace-ribbon mod-left");
    this.headerEl = createDomElement(
      "div",
      "workspace-ribbon-header basalt-drag-region",
    );
    this.leftDockToggle = createDockToggleControl({
      side: "left",
      className:
        "workspace-ribbon-button workspace-ribbon-toggle basalt-no-drag-region sat-type-label",
      initialExpanded: true,
      store: this.store,
      onClick: () => this.onToggleLeftDock?.(),
    });
    this.leftDockToggleEl = this.leftDockToggle.el;
    this.headerEl.append(this.leftDockToggleEl);

    this.bodyEl = createDomElement("div", "workspace-ribbon-body");
    this.topEl = createDomElement("div", "workspace-ribbon-top");
    this.bottomEl = createDomElement("div", "workspace-ribbon-bottom");
    this.bodyEl.append(this.topEl, this.bottomEl);

    this.containerEl.append(this.headerEl, this.bodyEl);
  }

  setLeftDockToggleHidden(hidden: boolean): void {
    this.leftDockToggleEl.hidden = hidden;
  }

  setTopItems(items: WorkspaceRibbonItem[]): void {
    this.topItems = [...items];
    this.renderTopItems();
  }

  setPluginItems(items: WorkspaceRibbonItem[]): void {
    this.pluginItems = [...items];
    this.renderTopItems();
  }

  setBottomItems(items: WorkspaceRibbonItem[]): void {
    this.bottomItems = [...items];
    this.renderSection(this.bottomEl, this.bottomItems, "bottom");
  }

  setActiveItem(id: string | null): void {
    if (this.activeId === id) return;
    this.activeId = id;
    this.applyActiveState();
  }

  addButton(options: RibbonButtonOptions): HTMLButtonElement {
    const button = this.createActionButton({
      id: options.id ?? `custom-${this.topEl.children.length}`,
      iconSvg: options.iconSvg ?? "",
      text: options.iconSvg ? undefined : options.text,
      label: options.ariaLabel,
      onClick: options.onClick,
      store: this.topStore,
    });
    this.topEl.append(button);
    return button;
  }

  refreshDockState(leftCollapsed: boolean): void {
    this.leftDockToggle.refresh(!leftCollapsed);
  }

  dispose(): void {
    this.topStore.dispose();
    this.bottomStore.dispose();
    this.store.dispose();
  }

  private renderTopItems(): void {
    this.renderSection(
      this.topEl,
      [...this.topItems, ...this.pluginItems],
      "top",
    );
  }

  private renderSection(
    container: HTMLElement,
    items: WorkspaceRibbonItem[],
    section: "top" | "bottom",
  ): void {
    if (section === "top") {
      this.topStore.dispose();
      this.topStore = new DisposableStore();
    } else {
      this.bottomStore.dispose();
      this.bottomStore = new DisposableStore();
    }
    const targetStore = section === "top" ? this.topStore : this.bottomStore;
    const buttons = items.map((item) =>
      this.createActionButton({
        id: item.id,
        iconSvg: item.iconSvg,
        label: item.label,
        onClick: item.onClick,
        store: targetStore,
      }),
    );
    container.replaceChildren(...buttons);
    this.applyActiveState();
  }

  private createActionButton(options: {
    id: string;
    iconSvg: string;
    text?: string;
    label: string;
    onClick: () => void;
    store: DisposableStore;
  }): HTMLButtonElement {
    const button = createDomElement(
      "button",
      "workspace-ribbon-button basalt-no-drag-region sat-type-label",
      options.text,
    );
    if (options.iconSvg) button.innerHTML = options.iconSvg;
    button.type = "button";
    button.dataset.ribbonItemId = options.id;
    button.setAttribute("aria-label", options.label);
    options.store.addEventListener(button, "click", () => options.onClick());
    return button;
  }

  private applyActiveState(): void {
    for (const group of [this.topEl, this.bottomEl]) {
      for (const child of Array.from(group.children)) {
        if (!(child instanceof HTMLElement)) continue;
        const isActive =
          this.activeId !== null &&
          child.dataset.ribbonItemId === this.activeId;
        child.classList.toggle("mod-active", isActive);
        if (isActive) {
          child.setAttribute("aria-current", "true");
        } else {
          child.removeAttribute("aria-current");
        }
      }
    }
  }
}
