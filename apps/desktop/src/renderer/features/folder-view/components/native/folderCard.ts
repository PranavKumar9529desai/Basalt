import { createIconSvg } from "@workspace/icons";
import { mountVanillaButton } from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type { ViewServices } from "@workspace/app-api";
import { createUntitledNoteInFolder } from "../../lib/folderActions";
import {
  PAPER_DROP_FAN,
  PAPER_FAN,
  PAPER_REST,
} from "../../lib/folderShape";
import { buildPreviewSlots, folderTileLabel } from "../../lib/folderSlots";
import { createExternalFileDrop } from "../../lib/externalFileDrop";
import type { MarkdownThumbnailRuntime } from "../../lib/markdownThumbnail";
import { previewVersionForPath } from "../../lib/previewCache";
import type { FolderViewEntry } from "../../types";
import { mountFolderShape } from "../FolderShape";
import { mountNotePreview, type NotePreviewHandle } from "./folderPreview";

const ACTION_PILL_CLASS =
  "size-6 rounded-full border border-[var(--sat-layout-border)] bg-[color-mix(in_oklch,var(--sat-editor-popover-bg)_92%,transparent)] text-[var(--sat-text-muted)] shadow-[var(--sat-shadow-md)] backdrop-blur-sm transition-[background-color,color,transform] duration-150 hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] motion-reduce:transition-none";

export interface FolderCardCallbacks {
  onOpen: (path: string, event?: MouseEvent) => void;
  onOpenMenu: (entry: FolderViewEntry, anchor: HTMLElement) => void;
  onRefresh: () => Promise<void>;
  onCreateNoteInFolder?: (
    folderPath: string,
  ) => void | Promise<void>;
  thumbnailRuntime: MarkdownThumbnailRuntime;
  services?: ViewServices;
}

export interface FolderCardHandle {
  readonly element: HTMLElement;
  update(next: {
    entry: FolderViewEntry;
    cardWidth: number;
    isDropTarget: boolean;
    isArriving: boolean;
    tabIndex: number;
  }): void;
  destroy(): void;
}

export function createFolderCard(
  initial: {
    entry: FolderViewEntry;
    cardWidth: number;
    isDropTarget: boolean;
    isArriving: boolean;
    tabIndex: number;
  },
  callbacks: FolderCardCallbacks,
): FolderCardHandle {
  const disposables = new DisposableStore();
  let entry = initial.entry;
  let cardWidth = initial.cardWidth;
  let isDropTarget = initial.isDropTarget;
  let isArriving = initial.isArriving;
  let currentTabIndex = initial.tabIndex;

  const root = document.createElement("div");
  root.dataset.folderCard = entry.path;
  root.className =
    "group relative h-full w-full rounded-[var(--sat-radius-xl)] transition-shadow";
  root.style.aspectRatio = "5 / 6";

  const externalDrop = createExternalFileDrop({
    folderPath: entry.path,
    refresh: callbacks.onRefresh,
    services: callbacks.services,
    stopPropagation: true,
    onError: () => undefined,
  });
  externalDrop.attach(root);

  const labelFor = (e: FolderViewEntry) => e.name || e.path;
  const previewChildrenFor = (e: FolderViewEntry) => e.preview_children ?? [];
  const childCountFor = (e: FolderViewEntry) =>
    e.child_count ?? previewChildrenFor(e).length;
  const countLabelFor = (e: FolderViewEntry) => {
    const count = childCountFor(e);
    return count === 0
      ? "Empty folder"
      : count === 1
        ? "1 item"
        : `${count} items`;
  };

  const labelEl = document.createElement("div");
  labelEl.className =
    "line-clamp-1 sat-type-compact font-medium text-[var(--sat-text-primary)]";
  const subEl = document.createElement("div");
  subEl.className =
    "truncate sat-type-micro text-[var(--sat-text-muted)]";
  const dropHint = document.createElement("span");
  dropHint.dataset.folderDropHint = "true";
  dropHint.className =
    "font-medium text-[var(--sat-accent-primary)]";

  const pocketContent = document.createElement("div");
  pocketContent.className =
    "flex h-full w-full flex-col justify-end px-3.5 pb-3 pr-16";
  pocketContent.append(labelEl, subEl);
  subEl.appendChild(dropHint);

  const cardHeight = Math.round((cardWidth * 6) / 5);
  const shape = mountFolderShape({
    width: cardWidth,
    height: cardHeight,
    pocketContent,
  });

  const paperLayers: Array<{
    layer: HTMLDivElement;
    preview: NotePreviewHandle | null;
    previewPath: string | undefined;
  }> = [];
  const rebuildPreviews = () => {
    for (const record of paperLayers) record.preview?.destroy();
    paperLayers.length = 0;
    // The stack is rebuilt from the current entry slots below.
    for (const child of Array.from(shape.stackEl.children)) child.remove();

    const slots = buildPreviewSlots(
      previewChildrenFor(entry),
      childCountFor(entry),
    );
    const layers = slots.map((slot, index) => ({ slot, index })).reverse();
    const previewWidth = Math.max(80, Math.round(cardWidth * 0.8));
    for (const { slot, index } of layers) {
      const previewPath =
        slot.kind === "blank" ? undefined : (slot.path ?? undefined);
      const layer = document.createElement("div");
      layer.dataset.folderPaper = String(index);
      if (previewPath !== undefined) {
        layer.dataset.folderPreviewPath = previewPath;
      }
      layer.className =
        "absolute inset-x-[10%] bottom-[8%] top-[12%] overflow-hidden rounded-[var(--sat-radius-lg)] border bg-[var(--sat-surface-3)] [transform:var(--paper-rest)] transition-[transform,border-color] duration-200 ease-out motion-reduce:transition-none";
      layer.style.setProperty("--paper-rest", PAPER_REST[index]!);
      layer.style.setProperty("--paper-fan", PAPER_FAN[index]!);
      layer.style.transitionDelay = `${index * 35}ms`;
      layer.style.zIndex = String(30 - index);
      let preview: NotePreviewHandle | null = null;
      if (slot.kind === "blank") {
        const blank = document.createElement("div");
        blank.dataset.folderBlank = "true";
        blank.className =
          "flex h-full w-full flex-col justify-center gap-2 bg-[var(--sat-surface-3)] px-3 opacity-50";
        for (const widthClass of ["w-3/4", "w-full", "w-2/3"]) {
          const line = document.createElement("span");
          line.className = `h-1.5 ${widthClass} rounded bg-[var(--sat-surface-1)]`;
          blank.appendChild(line);
        }
        layer.appendChild(blank);
      } else if (slot.kind === "folder") {
        const tile = document.createElement("div");
        tile.dataset.folderFolderTile = "true";
        tile.className =
          "flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--sat-surface-3)] p-2 text-[var(--sat-text-muted)]";
        const icon = createIconSvg("folder", {
          size: 20,
          className: "size-5 shrink-0",
        });
        if (icon) tile.appendChild(icon);
        const name = document.createElement("span");
        name.className =
          "w-full truncate text-center sat-type-micro";
        name.textContent = folderTileLabel(slot.path);
        tile.appendChild(name);
        layer.appendChild(tile);
      } else {
        preview = mountNotePreview(layer, {
          path: slot.path,
          version: previewVersionForPath(slot.path),
          cardWidth: previewWidth,
          align: "top",
          thumbnailRuntime: callbacks.thumbnailRuntime,
          services: callbacks.services,
        });
      }
      shape.stackEl.appendChild(layer);
      paperLayers.push({ layer, preview, previewPath });
    }
  };

  const surfaceBtn = mountVanillaButton({
    type: "button",
    className:
      "relative block h-full w-full overflow-visible rounded-none border-0 bg-transparent p-0 text-left font-normal focus-visible:ring-1 focus-visible:ring-[color-mix(in_oklch,var(--sat-text-muted)_45%,transparent)]",
    attributes: { "data-card-surface": "true" },
    onClick: (event) => {
      callbacks.onOpen(entry.path, event as MouseEvent | undefined);
    },
  });
  disposables.add(() => surfaceBtn.destroy());
  const surfaceEl = surfaceBtn.element;
  surfaceEl.style.aspectRatio = "5 / 6";
  surfaceEl.appendChild(shape.element);

  const setPressed = (pressed: boolean) => {
    shape.setState({ isPressed: pressed });
  };
  disposables.addEventListener(surfaceEl, "pointerdown", () => setPressed(true));
  disposables.addEventListener(surfaceEl, "pointerup", () => setPressed(false));
  disposables.addEventListener(surfaceEl, "pointerleave", () => setPressed(false));
  disposables.addEventListener(surfaceEl, "pointercancel", () => setPressed(false));
  disposables.addEventListener(surfaceEl, "auxclick", (event) => {
    const mouse = event as MouseEvent;
    if (mouse.button === 1) callbacks.onOpen(entry.path, mouse);
  });
  root.appendChild(surfaceEl);

  const actionsWrap = document.createElement("div");
  actionsWrap.className =
    "absolute bottom-2.5 right-2.5 z-40 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none";

  const handleCreateNote = () => {
    const targetFolder = entry.path;
    if (callbacks.onCreateNoteInFolder) {
      void Promise.resolve(
        callbacks.onCreateNoteInFolder(targetFolder),
      ).catch(() => undefined);
      return;
    }
    if (callbacks.services) {
      void createUntitledNoteInFolder(
        targetFolder,
        callbacks.services,
        callbacks.onRefresh,
      ).catch(() => undefined);
    }
  };

  const newNoteBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "New note in folder",
    className: ACTION_PILL_CLASS,
    onClick: (event) => {
      event?.stopPropagation();
      handleCreateNote();
    },
  });
  const plusIcon = createIconSvg("plus", {
    size: 14,
    className: "size-3.5",
  });
  if (plusIcon) newNoteBtn.element.appendChild(plusIcon);
  disposables.add(() => newNoteBtn.destroy());

  const menuBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "Actions for folder",
    className: ACTION_PILL_CLASS,
    attributes: { "data-entry-menu-trigger": "true" },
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

  actionsWrap.append(newNoteBtn.element, menuBtn.element);
  root.appendChild(actionsWrap);

  disposables.add(() => externalDrop.destroy());
  disposables.add(() => shape.destroy());
  disposables.add(() => {
    for (const record of paperLayers) record.preview?.destroy();
    paperLayers.length = 0;
  });

  let lastRenderedPath = "";

  const syncDropState = () => {
    const externalOver = externalDrop.isDragOver.get();
    const showDropTarget = isDropTarget || externalOver;
    shape.setState({ isDropTarget: showDropTarget });
    for (const record of paperLayers) {
      if (!record.layer) continue;
      const index = Number(record.layer.dataset.folderPaper ?? "0");
      const fan = showDropTarget
        ? PAPER_DROP_FAN[index]!
        : PAPER_FAN[index]!;
      record.layer.style.setProperty("--paper-fan", fan);
      record.layer.className =
        "absolute inset-x-[10%] bottom-[8%] top-[12%] overflow-hidden rounded-[var(--sat-radius-lg)] border bg-[var(--sat-surface-3)] [transform:var(--paper-rest)] transition-[transform,border-color] duration-200 ease-out motion-reduce:transition-none";
      if (showDropTarget) {
        record.layer.classList.add(
          "border-[var(--sat-accent-primary)]",
          "motion-safe:[transform:var(--paper-fan)]",
        );
      } else {
        record.layer.classList.add(
          "border-[var(--sat-layout-border)]",
          "motion-safe:group-hover:[transform:var(--paper-fan)]",
        );
      }
    }
    if (externalOver) {
      root.dataset.externalDropTarget = "true";
      root.classList.add(
        "ring-2",
        "ring-[var(--sat-accent-primary)]",
        "ring-offset-2",
        "ring-offset-[var(--sat-surface-1)]",
      );
    } else {
      delete root.dataset.externalDropTarget;
      root.classList.remove(
        "ring-2",
        "ring-[var(--sat-accent-primary)]",
        "ring-offset-2",
        "ring-offset-[var(--sat-surface-1)]",
      );
    }
    if (externalOver) {
      dropHint.textContent = "Drop files to import";
      subEl.replaceChildren(dropHint);
    } else if (isDropTarget) {
      dropHint.textContent = "Move into folder";
      subEl.replaceChildren(dropHint);
    } else {
      subEl.textContent = countLabelFor(entry);
    }
  };
  disposables.add(externalDrop.isDragOver.subscribe(syncDropState));

  const sync = () => {
    const label = labelFor(entry);
    const countLabel = countLabelFor(entry);
    labelEl.textContent = label;
    surfaceEl.setAttribute("aria-label", `${label}, ${countLabel}`);
    surfaceBtn.update({
      ariaLabel: `${label}, ${countLabel}`,
      attributes: {
        "data-card-surface": "true",
        tabIndex: currentTabIndex,
      },
    });
    newNoteBtn.update({ ariaLabel: `New note in ${label}` });
    menuBtn.update({ ariaLabel: `Actions for ${label}` });
    if (lastRenderedPath !== entry.path) {
      lastRenderedPath = entry.path;
      root.dataset.folderCard = entry.path;
      externalDrop.attach(root, entry.path);
      rebuildPreviews();
    } else {
      for (const record of paperLayers) {
        if (record.previewPath) {
          record.preview?.update({
            path: record.previewPath,
            version: previewVersionForPath(record.previewPath),
          });
        }
      }
    }
    shape.setState({ isDropTarget: isDropTarget || externalDrop.isDragOver.peek(), isArriving });
    syncDropState();
  };

  // Build preview layers for the initial entry before first sync.
  rebuildPreviews();
  lastRenderedPath = entry.path;
  sync();

  return {
    element: root,
    update(next) {
      const widthChanged = next.cardWidth !== cardWidth;
      entry = next.entry;
      cardWidth = next.cardWidth;
      isDropTarget = next.isDropTarget;
      isArriving = next.isArriving;
      currentTabIndex = next.tabIndex;
      if (widthChanged) {
        // Width changes rebuild the body grid rows; previews keep their size.
      }
      sync();
    },
    destroy() {
      disposables.dispose();
    },
  };
}
