/**
 * Native imperative `BasaltView` for the Empty ("New tab") view (ADR-0151).
 * Uses `mountVanillaButton` and pure `@workspace/icons` SVG glyphs so initial
 * workspace boot loads zero React for empty leaves.
 */
import type { BasaltView, ViewMountContext } from "@workspace/app-api";
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";

interface QuickAction {
  readonly label: string;
  readonly icon: string;
  readonly command: string;
  readonly shortcut?: string;
}

interface CommandExecutor {
  execute(commandId: string, ...args: unknown[]): unknown;
}

const QUICK_ACTIONS: readonly QuickAction[] = [
  {
    label: "New note",
    icon: "new-file",
    command: "app:new-file",
    shortcut: "Ctrl + N",
  },
  { label: "New base", icon: "layout-grid", command: "bases:create" },
  { label: "New canvas", icon: "split-view", command: "app:new-canvas" },
  {
    label: "Go to file",
    icon: "quick-open",
    command: "switcher:open",
    shortcut: "Ctrl + O",
  },
];

const ACTION_BUTTON_CLASS =
  "group inline-flex h-9 w-full items-center justify-start gap-2.5 rounded-full border border-[color-mix(in_oklch,var(--sat-layout-border)_85%,transparent)] bg-transparent px-3.5 sat-type-body font-normal text-[var(--sat-text-primary)] transition-[background-color,border-color,color] duration-150 hover:border-[color-mix(in_oklch,var(--sat-text-muted)_40%,var(--sat-layout-border))] hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_5%,transparent)] cursor-pointer select-none outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]";

export interface MountEmptyTabOptions {
  executeCommand: (commandId: string) => unknown;
}

export interface EmptyTabViewHandle {
  readonly element: HTMLDivElement;
  destroy(): void;
}

function readCommandExecutor(app: unknown): CommandExecutor | null {
  if (!app || typeof app !== "object") return null;
  const commands = (app as { commands?: unknown }).commands;
  if (
    commands &&
    typeof commands === "object" &&
    typeof (commands as CommandExecutor).execute === "function"
  ) {
    return commands as CommandExecutor;
  }
  return null;
}

/**
 * Mount the native empty-tab quick-action stack into `containerEl`.
 * Shared by both `createEmptyTabBasaltView` and the temporary React wrapper.
 */
export function mountEmptyTabView(
  containerEl: HTMLElement,
  options: MountEmptyTabOptions,
): EmptyTabViewHandle {
  const buttons: VanillaControl<VanillaButtonOptions>[] = [];
  let destroyed = false;

  const root = document.createElement("div");
  root.setAttribute("data-basalt-empty-tab", "");
  root.className = "flex h-full w-full items-center justify-center p-6";

  const stack = document.createElement("div");
  stack.className = "flex w-52 flex-col gap-2";

  for (const action of QUICK_ACTIONS) {
    const btn = mountVanillaButton({
      type: "button",
      ariaLabel: action.label,
      className: ACTION_BUTTON_CLASS,
      attributes: { "data-empty-action": action.command },
      onClick: () => {
        if (destroyed) return;
        void options.executeCommand(action.command);
      },
    });
    const icon = createIconSvg(action.icon, {
      size: 15,
      stroke: 1.75,
      className:
        "shrink-0 text-[var(--sat-text-muted)] transition-colors group-hover:text-[var(--sat-text-primary)]",
    });
    if (icon) btn.element.appendChild(icon);

    const label = document.createElement("span");
    label.textContent = action.label;
    btn.element.appendChild(label);

    if (action.shortcut) {
      const kbd = document.createElement("kbd");
      kbd.className =
        "ml-auto rounded-full bg-[color-mix(in_oklch,var(--sat-text-primary)_7%,transparent)] px-2 py-0.5 font-sans sat-type-micro text-[var(--sat-text-muted)]";
      kbd.textContent = action.shortcut;
      btn.element.appendChild(kbd);
    }

    buttons.push(btn);
    stack.appendChild(btn.element);
  }

  root.appendChild(stack);
  containerEl.replaceChildren(root);

  return {
    element: root,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const btn of buttons) btn.destroy();
      buttons.length = 0;
      root.remove();
    },
  };
}

export interface CreateEmptyTabViewOptions {
  executeCommand?: (commandId: string) => unknown;
}

/**
 * Create a native `BasaltView` instance for the `"empty"` view type, mounted
 * directly through `ViewHost` with zero React dependency.
 */
export function createEmptyTabBasaltView(
  options: CreateEmptyTabViewOptions = {},
): BasaltView {
  let handle: EmptyTabViewHandle | null = null;

  return {
    type: "empty",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      const executor = readCommandExecutor(ctx.app);
      handle = mountEmptyTabView(containerEl, {
        executeCommand:
          options.executeCommand ??
          ((commandId) => executor?.execute(commandId)),
      });
    },
    dispose(): void {
      handle?.destroy();
      handle = null;
    },
  };
}
