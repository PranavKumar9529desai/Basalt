import { DisposableStore, joinPath, segmentsOf } from "@workspace/utils/pure";
import { mountVanillaButton } from "../ui/vanilla-primitive";

export interface LeafPathCrumb {
  readonly name: string;
  readonly path: string;
}

export interface LeafPathTitle {
  readonly text: string;
  readonly edit?: {
    readonly ariaLabel: string;
    readonly onClick: () => void;
  };
}

export interface MountLeafPathOptions {
  readonly crumbs: readonly LeafPathCrumb[];
  readonly title: LeafPathTitle;
  readonly onCrumbClick?: (crumb: LeafPathCrumb, event: MouseEvent) => void;
}

export interface LeafPathHandle {
  readonly element: HTMLDivElement;
  update(next: Partial<MountLeafPathOptions>): void;
  destroy(): void;
}

const CRUMB_CLASS =
  "inline-flex h-auto max-w-[140px] min-w-0 shrink cursor-pointer items-center whitespace-nowrap border-none bg-transparent px-1 py-0.5 sat-type-body font-normal text-[var(--sat-text-muted)] transition-colors hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-primary)] focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]";

const EDIT_TITLE_CLASS =
  "inline-flex h-auto min-w-0 max-w-full shrink-0 cursor-text items-center whitespace-nowrap border-none bg-transparent px-1 py-0.5 text-left sat-type-body font-normal text-[var(--sat-text-muted)] transition-colors hover:bg-transparent focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]";

const TITLE_CLASS =
  "view-header-title min-w-0 truncate whitespace-nowrap px-1 py-0.5 sat-type-body font-normal";

export function breadcrumbsForPath(path: string): {
  readonly crumbs: LeafPathCrumb[];
  readonly lastSegment: string;
} {
  const segments = segmentsOf(path);
  const crumbs = segments.slice(0, -1).map((name, index) => ({
    name,
    path: segments
      .slice(0, index + 1)
      .reduce((acc, part) => joinPath(acc, part), ""),
  }));
  return { crumbs, lastSegment: segments[segments.length - 1] ?? "" };
}

export function mountLeafPath(options: MountLeafPathOptions): LeafPathHandle {
  let current: MountLeafPathOptions = { ...options };
  let destroyed = false;
  let renderStore = new DisposableStore();

  const element = document.createElement("div");
  element.setAttribute("data-basalt-leaf-path", "");
  element.className =
    "flex min-w-0 max-w-full flex-nowrap items-center gap-1 overflow-hidden whitespace-nowrap";

  const render = () => {
    if (destroyed) return;
    renderStore.dispose();
    renderStore = new DisposableStore();
    element.replaceChildren();

    for (const crumb of current.crumbs) {
      const item = document.createElement("span");
      item.className =
        "flex min-w-0 shrink items-center gap-0.5 whitespace-nowrap";

      const button = mountVanillaButton({
        type: "button",
        ariaLabel: `Folder ${crumb.name}`,
        className: CRUMB_CLASS,
        onClick: (event) => {
          current.onCrumbClick?.(crumb, event as MouseEvent);
        },
      });
      const label = document.createElement("span");
      label.className = "min-w-0 truncate whitespace-nowrap";
      label.textContent = crumb.name;
      button.element.appendChild(label);
      renderStore.add(() => button.destroy());

      const separator = document.createElement("span");
      separator.className =
        "shrink-0 select-none sat-type-label text-[var(--sat-text-faint)]";
      separator.setAttribute("aria-hidden", "true");
      separator.textContent = "/";

      item.append(button.element, separator);
      element.appendChild(item);
    }

    const title = current.title;
    if (title.edit) {
      const button = mountVanillaButton({
        type: "button",
        ariaLabel: title.edit.ariaLabel,
        className: EDIT_TITLE_CLASS,
        onClick: () => title.edit?.onClick(),
      });
      const text = document.createElement("span");
      text.setAttribute("data-basalt-leaf-title", "");
      text.className = "view-header-title min-w-0 truncate whitespace-nowrap";
      text.textContent = title.text;
      button.element.appendChild(text);
      renderStore.add(() => button.destroy());
      element.appendChild(button.element);
    } else {
      const text = document.createElement("span");
      text.setAttribute("data-basalt-leaf-title", "");
      text.className = TITLE_CLASS;
      text.textContent = title.text;
      element.appendChild(text);
    }
  };

  render();

  return {
    element,
    update(next) {
      if (destroyed) return;
      current = { ...current, ...next };
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      renderStore.dispose();
      element.remove();
    },
  };
}
