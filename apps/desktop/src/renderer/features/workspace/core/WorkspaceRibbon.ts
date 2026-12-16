import { basaltMarkSvg } from "@workspace/ui/components/brand";
import {
  dockToggleSvg,
  glyphSvg,
  obsidianIconSvg,
  type GlyphName,
  type ObsidianGlyphName,
} from "@workspace/ui/components/icons";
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
  onClick: () => void;
}

/**
 * Ribbon icon identity: a glyph id resolved to SVG by the ribbon itself.
 * Raw SVG strings stay out of the item API (callers are the shell's own
 * glyph helpers), and plugin items carry the fixed `plug` glyph id.
 */
export type RibbonItemIcon =
  | { kind: "glyph"; name: GlyphName }
  | { kind: "obsidian"; name: ObsidianGlyphName }
  | { kind: "brand" };

function ribbonIconSvg(icon: RibbonItemIcon): string {
  switch (icon.kind) {
    case "glyph":
      return glyphSvg(icon.name, 16, 2);
    case "obsidian":
      return obsidianIconSvg(icon.name, 16, 2);
    case "brand":
      return basaltMarkSvg(20);
  }
}

export interface WorkspaceRibbonItem {
  id: string;
  icon: RibbonItemIcon;
  label: string;
  onClick: () => void;
  /** Ribbon section: header actions (default) or the bottom settings group. */
  section?: "actions" | "settings" | "top" | "bottom";
}

export interface RibbonItemRegistration {
  dispose(): void;
}

/**
 * Far-left quick-access bar (`.workspace-ribbon.side-dock-ribbon.mod-primary`,
 * legacy `.mod-left` kept for the stylesheet). Matches Obsidian's header-band
 * + vertical body seam split: the top 40px corner cell hosts the left-dock
 * sidebar toggle; the body below owns `.side-dock-actions` (top) and
 * `.side-dock-settings` (bottom) groups fed via `registerItem`.
 */
export class WorkspaceRibbon {
  readonly containerEl: HTMLElement;
  readonly headerEl: HTMLElement;
  readonly bodyEl: HTMLElement;
  readonly topEl: HTMLElement;
  readonly bottomEl: HTMLElement;
  readonly leftDockToggleEl: HTMLButtonElement;
  onToggleLeftDock: (() => void) | null = null;
  private collapsedState = false;

  private readonly store = new DisposableStore();
  private readonly leftDockToggle: DockToggleControl;
  private topStore = new DisposableStore();
  private bottomStore = new DisposableStore();
  private topItems: WorkspaceRibbonItem[] = [];
  private pluginItems: WorkspaceRibbonItem[] = [];
  private bottomItems: WorkspaceRibbonItem[] = [];
  private registeredItems: WorkspaceRibbonItem[] = [];
  private activeId: string | null = null;

  constructor() {
    this.containerEl = createDomElement("div", "workspace-ribbon side-dock-ribbon mod-primary mod-left");
    this.headerEl = createDomElement(
      "div",
      "workspace-ribbon-header basalt-drag-region",
    );
    this.leftDockToggle = createDockToggleControl({
      side: "left",
      className:
        "sidebar-toggle-button mod-left workspace-ribbon-button workspace-ribbon-toggle basalt-no-drag-region sat-type-label",
      initialExpanded: true,
      store: this.store,
      onClick: () => this.onToggleLeftDock?.(),
    });
    this.leftDockToggleEl = this.leftDockToggle.el;
    this.headerEl.append(this.leftDockToggleEl);

    this.bodyEl = createDomElement("div", "workspace-ribbon-body");
    this.topEl = createDomElement("div", "workspace-ribbon-top side-dock-actions");
    this.bottomEl = createDomElement("div", "workspace-ribbon-bottom side-dock-settings");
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
    this.renderBottomItems();
  }

  /** Declaratively add one ribbon action (top) or settings (bottom) item. */
  registerItem(item: WorkspaceRibbonItem): RibbonItemRegistration {
    this.registeredItems = [...this.registeredItems.filter((c) => c.id !== item.id), item];
    if (this.isSettingsItem(item)) this.renderBottomItems();
    else this.renderTopItems();
    return { dispose: () => this.unregisterItem(item.id) };
  }

  unregisterItem(id: string): void {
    if (!this.registeredItems.some((item) => item.id === id)) return;
    this.registeredItems = this.registeredItems.filter((item) => item.id !== id);
    this.renderTopItems();
    this.renderBottomItems();
  }

  setCollapsedState(collapsed: boolean): void {
    this.collapsedState = collapsed;
    this.containerEl.classList.toggle("is-collapsed", collapsed);
    this.leftDockToggle.refresh(!collapsed);
  }

  setCollapsed(collapsed: boolean): void { this.setCollapsedState(collapsed); }

  getCollapsedState(): boolean { return this.collapsedState; }

  private isSettingsItem(item: WorkspaceRibbonItem): boolean {
    return item.section === "settings" || item.section === "bottom";
  }

  private renderBottomItems(): void {
    this.renderSection(
      this.bottomEl,
      [...this.bottomItems, ...this.registeredItems.filter((i) => this.isSettingsItem(i))],
      "bottom",
    );
  }

  setActiveItem(id: string | null): void {
    if (this.activeId === id) return;
    this.activeId = id;
    this.applyActiveState();
  }

  addButton(options: RibbonButtonOptions): HTMLButtonElement {
    const button = this.createActionButton({
      id: options.id ?? `custom-${this.topEl.children.length}`,
      text: options.text,
      label: options.ariaLabel,
      onClick: options.onClick,
      store: this.topStore,
    });
    this.topEl.append(button);
    return button;
  }

  refreshDockState(leftCollapsed: boolean): void {
    this.setCollapsedState(leftCollapsed);
  }

  dispose(): void {
    this.topStore.dispose();
    this.bottomStore.dispose();
    this.store.dispose();
  }

  private renderTopItems(): void {
    this.renderSection(
      this.topEl,
      [
        ...this.topItems,
        ...this.registeredItems.filter((i) => !this.isSettingsItem(i)),
        ...this.pluginItems,
      ],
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
        icon: item.icon,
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
    icon?: RibbonItemIcon;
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
    if (options.icon) button.innerHTML = ribbonIconSvg(options.icon);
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
