import { createIconSvg } from "@workspace/icons";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import { previewVersionFor } from "../../lib/previewCache";
import type { FolderViewEntry } from "../../types";
import type { FolderCardCallbacks } from "./folderCard";
import { mountNotePreview } from "./folderPreview";

export interface FolderNoteCardHandle {
  readonly element: HTMLElement;
  update(next: {
    entry: FolderViewEntry;
    cardWidth: number;
    tabIndex: number;
  }): void;
  destroy(): void;
}

export function createFolderNoteCard(
  initial: {
    entry: FolderViewEntry;
    cardWidth: number;
    tabIndex: number;
  },
  callbacks: Pick<
    FolderCardCallbacks,
    "onOpen" | "onOpenMenu" | "thumbnailRuntime" | "services"
  >,
): FolderNoteCardHandle {
  const disposables = new DisposableStore();
  let entry = initial.entry;
  let cardWidth = initial.cardWidth;
  let tabIndex = initial.tabIndex;

  const root = document.createElement("div");
  root.dataset.noteCard = entry.path;
  root.className =
    "group relative flex h-full w-full flex-col overflow-hidden rounded-[var(--sat-radius-xl)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] transition-[transform,border-color,box-shadow] duration-150 ease-out hover:-translate-y-0.5 hover:border-[color-mix(in_oklch,var(--sat-text-muted)_45%,var(--sat-layout-border))] hover:shadow-[var(--sat-shadow-md)] motion-reduce:transition-none";
  root.style.aspectRatio = "5 / 6";

  const surfaceBtn = mountVanillaButton({
    type: "button",
    className:
      "relative flex h-full w-full flex-col p-0 text-left font-normal focus-visible:ring-1 focus-visible:ring-[color-mix(in_oklch,var(--sat-text-muted)_45%,transparent)]",
    attributes: { "data-card-surface": "true" },
    onClick: (event) => {
      callbacks.onOpen(entry.path, event as MouseEvent | undefined);
    },
  });
  disposables.add(() => surfaceBtn.destroy());
  const surfaceEl = surfaceBtn.element;
  disposables.addEventListener(surfaceEl, "auxclick", (event) => {
    const mouse = event as MouseEvent;
    if (mouse.button === 1) callbacks.onOpen(entry.path, mouse);
  });

  const previewWrap = document.createElement("div");
  previewWrap.className =
    "relative min-h-0 flex-1 overflow-hidden bg-[var(--sat-surface-3)]";
  const preview = mountNotePreview(previewWrap, {
    path: entry.path,
    version: previewVersionFor(entry),
    cardWidth,
    align: "top",
    thumbnailRuntime: callbacks.thumbnailRuntime,
    services: callbacks.services,
  });

  surfaceEl.appendChild(previewWrap);

  const footer = document.createElement("div");
  footer.className = "flex shrink-0 items-center gap-1.5 px-3 py-2";
  const kindIcon = document.createElement("span");
  kindIcon.className = "shrink-0 text-[var(--sat-text-muted)]";
  const labelEl = document.createElement("span");
  labelEl.className =
    "line-clamp-1 sat-type-compact font-medium text-[var(--sat-text-primary)]";
  footer.append(kindIcon, labelEl);
  surfaceEl.appendChild(footer);
  root.appendChild(surfaceEl);

  const menuBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Actions for note",
    attributes: { "data-entry-menu-trigger": "true" },
    className:
      "size-6 rounded-full border border-[var(--sat-layout-border)] bg-[color-mix(in_oklch,var(--sat-editor-popover-bg)_92%,transparent)] text-[var(--sat-text-muted)] shadow-[var(--sat-shadow-md)] backdrop-blur-sm hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
    onClick: (event) => {
      event?.stopPropagation();
      callbacks.onOpenMenu(entry, menuBtn.element);
    },
  });
  const dotsIcon = createIconSvg("dots", {
    size: 14,
    className: "size-3.5",
  });
  if (dotsIcon) menuBtn.element.appendChild(dotsIcon);
  disposables.add(() => menuBtn.destroy());
  const actionsWrap = document.createElement("div");
  actionsWrap.className =
    "absolute bottom-2 right-2 z-40 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none";
  actionsWrap.appendChild(menuBtn.element);
  root.appendChild(actionsWrap);

  disposables.add(() => preview.destroy());

  const sync = () => {
    const label = entry.name || entry.path;
    root.dataset.noteCard = entry.path;
    surfaceEl.setAttribute("aria-label", label);
    surfaceBtn.setAttributes({
      "data-card-surface": "true",
      tabIndex: String(tabIndex),
    });
    menuBtn.update({ ariaLabel: `Actions for ${label}` });
    const icon = createIconSvg(
      entry.kind === "asset" ? "paperclip" : "file-text",
      { size: 13, className: "shrink-0" },
    );
    kindIcon.replaceChildren(...(icon ? [icon] : []));
    labelEl.textContent = label;
    preview.update({
      path: entry.path,
      version: previewVersionFor(entry),
      cardWidth,
    });
    const existingBadge = previewWrap.querySelector<HTMLElement>(
      "[data-note-asset-badge]",
    );
    if (entry.kind === "asset") {
      const extension = entry.extension ?? "file";
      if (existingBadge) {
        existingBadge.textContent = extension;
      } else {
        const badge = document.createElement("span");
        badge.dataset.noteAssetBadge = "true";
        badge.className =
          "absolute right-2 top-2 rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1.5 py-0.5 sat-type-micro uppercase text-[var(--sat-text-muted)]";
        badge.textContent = extension;
        previewWrap.appendChild(badge);
      }
    } else {
      existingBadge?.remove();
    }
  };
  sync();

  return {
    element: root,
    update(next) {
      entry = next.entry;
      cardWidth = next.cardWidth;
      tabIndex = next.tabIndex;
      sync();
    },
    destroy() {
      disposables.dispose();
    },
  };
}
