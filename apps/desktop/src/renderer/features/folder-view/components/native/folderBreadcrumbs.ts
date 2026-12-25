import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaMenu,
  type VanillaMenu,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import { folderUriFor, joinPath, segmentsOf } from "@workspace/utils";

const COMPACT_BREADCRUMB_WIDTH = 320;
const COMPACT_VISIBLE_TAIL = 2;

export interface FolderBreadcrumbsHandle {
  readonly element: HTMLElement;
  update(folderPath: string): void;
  destroy(): void;
}

/** Native breadcrumb trail with compact hidden-segment menu. */
export function mountFolderBreadcrumbs(
  initialFolderPath: string,
  onNavigate: (folderUri: string, event?: MouseEvent) => void,
): FolderBreadcrumbsHandle {
  const nav = document.createElement("nav");
  nav.setAttribute("aria-label", "Folder breadcrumbs");
  nav.className = "flex min-w-0 items-center gap-0.5 overflow-hidden";
  let folderPath = initialFolderPath;
  let compact = false;
  let destroyed = false;
  let renderStore = new DisposableStore();
  let observer: ResizeObserver | null = null;

  const render = () => {
    if (destroyed) return;
    renderStore.dispose();
    renderStore = new DisposableStore();
    nav.replaceChildren();
    const segments = segmentsOf(folderPath);
    const crumbs = segments.map((name, index) => {
      const path = segments
        .slice(0, index + 1)
        .reduce((acc, part) => joinPath(acc, part), "");
      return { name, path };
    });
    const collapsed = compact && crumbs.length > COMPACT_VISIBLE_TAIL;
    const hiddenCrumbs = collapsed ? crumbs.slice(0, -COMPACT_VISIBLE_TAIL) : [];
    const visibleCrumbs = collapsed ? crumbs.slice(-COMPACT_VISIBLE_TAIL) : crumbs;
    if (collapsed) nav.dataset.breadcrumbsCompact = "true";
    else delete nav.dataset.breadcrumbsCompact;

    if (crumbs.length === 0) {
      const current = document.createElement("span");
      current.className =
        "inline-flex min-w-0 items-center gap-1.5 truncate px-1.5 py-0.5 sat-type-compact font-medium text-[var(--sat-text-primary)]";
      const icon = createIconSvg("folder", {
        size: 14,
        className: "shrink-0 text-[var(--sat-text-muted)]",
      });
      if (icon) current.appendChild(icon);
      const label = document.createElement("span");
      label.setAttribute("aria-current", "page");
      label.className = "truncate";
      label.textContent = "Vault";
      current.appendChild(label);
      nav.appendChild(current);
    } else {
      const vaultBtn = mountVanillaButton({
        type: "button",
        className:
          "h-6 shrink-0 gap-1 rounded-[var(--sat-radius-md)] px-1.5 sat-type-compact text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
        onClick: (event) =>
          onNavigate(folderUriFor(""), event as MouseEvent | undefined),
      });
      const icon = createIconSvg("folder", {
        size: 13,
        className: "shrink-0",
      });
      if (icon) vaultBtn.element.appendChild(icon);
      const label = document.createElement("span");
      label.textContent = "Vault";
      vaultBtn.element.appendChild(label);
      renderStore.add(() => vaultBtn.destroy());
      nav.appendChild(vaultBtn.element);
    }

    if (collapsed) {
      const wrap = document.createElement("span");
      wrap.className = "flex min-w-0 items-center gap-0.5";
      const chevron = createIconSvg("chevron-right", {
        size: 12,
        className: "shrink-0 text-[var(--sat-text-faint)]",
      });
      if (chevron) wrap.appendChild(chevron);
      let menu: VanillaMenu | null = null;
      menu = mountVanillaMenu({
        open: false,
        side: "bottom",
        align: "start",
        sideOffset: 4,
        ariaLabel: "Show hidden folders",
        triggerClassName:
          "h-6 rounded-[var(--sat-radius-md)] px-1.5 sat-type-compact text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
        className: "max-h-64 min-w-40",
        items: hiddenCrumbs.map((crumb) => ({
          value: crumb.path,
          label: crumb.name,
          icon: createIconSvg("folder", { size: 13 }),
        })),
        onOpenChange: (nextOpen) => menu?.setOpen(nextOpen),
        onAction: (value) => {
          menu?.setOpen(false);
          onNavigate(folderUriFor(value));
        },
      });
      if (menu.trigger) {
        menu.trigger.textContent = "…";
        wrap.appendChild(menu.trigger);
      }
      renderStore.add(() => menu?.destroy());
      nav.appendChild(wrap);
    }

    visibleCrumbs.forEach((crumb, index) => {
      const isLast = index === visibleCrumbs.length - 1;
      const wrap = document.createElement("span");
      wrap.className = "flex min-w-0 items-center gap-0.5";
      const chevron = createIconSvg("chevron-right", {
        size: 12,
        className: "shrink-0 text-[var(--sat-text-faint)]",
      });
      if (chevron) wrap.appendChild(chevron);
      if (isLast) {
        const current = document.createElement("span");
        current.setAttribute("aria-current", "page");
        current.className =
          "min-w-0 truncate px-1.5 py-0.5 sat-type-compact font-medium text-[var(--sat-text-primary)]";
        current.textContent = crumb.name;
        wrap.appendChild(current);
      } else {
        const btn = mountVanillaButton({
          type: "button",
          className:
            "h-6 min-w-0 max-w-[140px] shrink rounded-[var(--sat-radius-md)] px-1.5 sat-type-compact text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
          onClick: (event) =>
            onNavigate(
              folderUriFor(crumb.path),
              event as MouseEvent | undefined,
            ),
        });
        const name = document.createElement("span");
        name.className = "truncate";
        name.textContent = crumb.name;
        btn.element.appendChild(name);
        renderStore.add(() => btn.destroy());
        wrap.appendChild(btn.element);
      }
      nav.appendChild(wrap);
    });
  };

  const measure = () => {
    if (destroyed) return;
    const width = nav.getBoundingClientRect().width;
    const next = width > 0 && width < COMPACT_BREADCRUMB_WIDTH;
    if (next !== compact) {
      compact = next;
      render();
    }
  };

  render();
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(measure);
    observer.observe(nav);
  }
  measure();

  return {
    element: nav,
    update(nextFolderPath) {
      if (destroyed || nextFolderPath === folderPath) return;
      folderPath = nextFolderPath;
      render();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      observer?.disconnect();
      observer = null;
      renderStore.dispose();
      nav.remove();
    },
  };
}
