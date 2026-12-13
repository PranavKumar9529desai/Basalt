import { DisposableStore } from "@workspace/utils";
import { createDomElement } from "./WorkspaceItem";

export interface RibbonButtonOptions {
  ariaLabel: string;
  text: string;
  onClick: () => void;
}

/**
 * Far-left quick-access bar (`.workspace-ribbon.mod-left`). Its dock toggle
 * buttons are real `<button>` elements the workspace wires to the sidedocks.
 */
export class WorkspaceRibbon {
  readonly containerEl: HTMLElement;
  readonly leftDockToggleEl: HTMLButtonElement;
  readonly rightDockToggleEl: HTMLButtonElement;
  onToggleLeftDock: (() => void) | null = null;
  onToggleRightDock: (() => void) | null = null;

  private readonly store = new DisposableStore();

  constructor() {
    this.containerEl = createDomElement("div", "workspace-ribbon mod-left");
    this.leftDockToggleEl = this.createDockToggle(
      "L",
      "Toggle left dock",
      () => this.onToggleLeftDock?.(),
    );
    this.rightDockToggleEl = this.createDockToggle(
      "R",
      "Toggle right dock",
      () => this.onToggleRightDock?.(),
    );
    this.containerEl.append(this.leftDockToggleEl, this.rightDockToggleEl);
  }

  addButton(options: RibbonButtonOptions): HTMLButtonElement {
    const button = createDomElement(
      "button",
      "workspace-ribbon-button sat-type-label",
      options.text,
    );
    button.type = "button";
    button.setAttribute("aria-label", options.ariaLabel);
    this.store.addEventListener(button, "click", () => options.onClick());
    this.containerEl.append(button);
    return button;
  }

  refreshDockState(leftCollapsed: boolean, rightCollapsed: boolean): void {
    this.leftDockToggleEl.setAttribute(
      "aria-expanded",
      String(!leftCollapsed),
    );
    this.rightDockToggleEl.setAttribute(
      "aria-expanded",
      String(!rightCollapsed),
    );
    this.leftDockToggleEl.classList.toggle("mod-active", !leftCollapsed);
    this.rightDockToggleEl.classList.toggle("mod-active", !rightCollapsed);
  }

  dispose(): void {
    this.store.dispose();
  }

  private createDockToggle(
    text: string,
    ariaLabel: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const button = createDomElement(
      "button",
      "workspace-ribbon-button sat-type-label",
      text,
    );
    button.type = "button";
    button.setAttribute("aria-label", ariaLabel);
    button.setAttribute("aria-expanded", "false");
    this.store.addEventListener(button, "click", () => onClick());
    return button;
  }
}
