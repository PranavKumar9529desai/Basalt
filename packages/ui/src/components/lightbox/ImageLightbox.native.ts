import { createIconSvg } from "@workspace/icons";
import { DisposableStore } from "@workspace/utils/pure";
import {
  mountVanillaButton,
  mountVanillaDialog,
  mountVanillaTooltip,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaDialog,
  type VanillaTooltip,
} from "../ui/vanilla-primitive";
import { cn } from "../../lib/utils";
import type { ImageLightboxProps, LightboxImage } from "./types";

export interface ImageLightboxHandle {
  update(next: Partial<ImageLightboxProps>): void;
  destroy(): void;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 10;

const LIGHTBOX_CLASS =
  "basalt-no-drag-region fixed inset-0 m-0 z-50 flex h-full w-full max-h-none max-w-none flex-col items-center justify-between select-none border-0 p-0 bg-black/92 backdrop-blur-md outline-none animate-in fade-in duration-150";

const TOOLBAR_BUTTON_CLASS =
  "inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] border-0 bg-transparent p-0 text-white/70 transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-40";

const CAROUSEL_BUTTON_CLASS =
  "inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-black/40 p-0 text-white/70 transition-colors hover:bg-black/70 hover:text-white disabled:pointer-events-none disabled:opacity-40";

interface ButtonRecord {
  control: VanillaControl<VanillaButtonOptions>;
  tooltip: VanillaTooltip;
}

function createIconButton(
  label: string,
  iconName: string,
  iconSize: number,
  className: string,
  onClick: () => void,
  iconClassName?: string,
): ButtonRecord {
  const control = mountVanillaButton({
    type: "button",
    ariaLabel: label,
    className,
    onClick,
  });
  const icon = createIconSvg(iconName, {
    size: iconSize,
    ...(iconClassName ? { className: iconClassName } : {}),
  });
  if (icon) control.element.appendChild(icon);
  const tooltip = mountVanillaTooltip({
    triggerEl: control.element,
    text: label,
    side: "bottom",
    delay: 400,
  });
  return { control, tooltip };
}

/**
 * Native fullscreen image lightbox (ADR-0151): zoom/pan canvas, keyboard
 * navigation, copy/open-system actions with themed tooltips, and cleanup
 * through the handle.
 */
export function mountImageLightbox(
  initial: ImageLightboxProps,
): ImageLightboxHandle {
  let current: ImageLightboxProps = { ...initial };
  let destroyed = false;
  let open = false;
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let dragging = false;
  let hasError = false;
  let dragStart = { x: 0, y: 0, panX: 0, panY: 0 };
  let contentEl: HTMLDivElement | null = null;

  const disposables = new DisposableStore();

  let zoomOutBtn: ButtonRecord | null = null;
  let zoomInBtn: ButtonRecord | null = null;
  let resetZoomBtn: ButtonRecord | null = null;
  let copyBtn: ButtonRecord | null = null;
  let openSystemBtn: ButtonRecord | null = null;
  let closeBtn: ButtonRecord | null = null;
  let prevBtn: ButtonRecord | null = null;
  let nextBtn: ButtonRecord | null = null;
  let zoomLabelEl: HTMLSpanElement | null = null;
  let counterEl: HTMLSpanElement | null = null;
  let titleEl: HTMLSpanElement | null = null;
  let altEl: HTMLSpanElement | null = null;
  let imageEl: HTMLImageElement | null = null;
  let errorEl: HTMLDivElement | null = null;
  let canvasEl: HTMLDivElement | null = null;
  let prevWrap: ButtonRecord | null = null;
  let nextWrap: ButtonRecord | null = null;

  const currentItem = (): LightboxImage | undefined =>
    current.items[current.activeIndex];

  const handlePrev = (): void => {
    const { items, activeIndex, onIndexChange } = current;
    if (items.length <= 1) return;
    onIndexChange((activeIndex - 1 + items.length) % items.length);
  };

  const handleNext = (): void => {
    const { items, activeIndex, onIndexChange } = current;
    if (items.length <= 1) return;
    onIndexChange((activeIndex + 1) % items.length);
  };

  const handleZoomIn = (): void => {
    zoom = Math.min(MAX_ZOOM, Math.round(zoom * 1.25 * 10) / 10);
    renderImage();
  };

  const handleZoomOut = (): void => {
    const next = Math.max(MIN_ZOOM, Math.round((zoom / 1.25) * 10) / 10);
    zoom = next;
    if (next <= 1) {
      panX = 0;
      panY = 0;
    }
    renderImage();
  };

  const handleZoomReset = (): void => {
    zoom = 1;
    panX = 0;
    panY = 0;
    renderImage();
  };

  const resetView = (): void => {
    zoom = 1;
    panX = 0;
    panY = 0;
    hasError = false;
    dragging = false;
  };

  const renderImage = (): void => {
    if (!contentEl) return;
    if (zoomLabelEl) zoomLabelEl.textContent = `${Math.round(zoom * 100)}%`;
    if (imageEl) {
      imageEl.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoom})`;
      imageEl.style.transition = dragging
        ? "none"
        : "transform 150ms ease-out";
      imageEl.hidden = hasError;
    }
    if (errorEl) {
      errorEl.hidden = !hasError;
      const item = currentItem();
      const text = errorEl.querySelector("span");
      if (text && item) text.textContent = `Could not load ${item.target}`;
    }
    if (canvasEl) {
      canvasEl.style.cursor =
        zoom > 1 ? (dragging ? "grabbing" : "grab") : "zoom-in";
    }
    if (prevBtn) prevBtn.control.update({ disabled: current.items.length <= 1 });
    if (nextBtn) nextBtn.control.update({ disabled: current.items.length <= 1 });
  };

  const syncHeaderAndToolbar = (): void => {
    const item = currentItem();
    if (!item) return;
    if (counterEl) {
      counterEl.textContent =
        current.items.length > 1
          ? `${current.activeIndex + 1} / ${current.items.length}`
          : "";
      counterEl.hidden = current.items.length <= 1;
    }
    if (titleEl) titleEl.textContent = item.title || item.target;
    if (altEl) {
      altEl.textContent =
        item.alt && item.alt !== item.target ? `(${item.alt})` : "";
      altEl.hidden = !item.alt || item.alt === item.target;
    }
    if (imageEl) {
      imageEl.src = item.url;
      imageEl.alt = item.alt || item.target;
    }
    if (copyBtn) {
      copyBtn.control.element.hidden = !current.onCopyImage;
      copyBtn.control.update({ disabled: !current.onCopyImage });
    }
    if (openSystemBtn) {
      openSystemBtn.control.element.hidden = !current.onOpenSystem;
      openSystemBtn.control.update({ disabled: !current.onOpenSystem });
    }
    if (prevBtn) {
      prevBtn.control.element.hidden = current.items.length <= 1;
      prevBtn.control.update({ disabled: current.items.length <= 1 });
    }
    if (nextBtn) {
      nextBtn.control.element.hidden = current.items.length <= 1;
      nextBtn.control.update({ disabled: current.items.length <= 1 });
    }
    renderImage();
  };

  const destroyContent = (): void => {
    for (const record of [
      zoomOutBtn,
      zoomInBtn,
      resetZoomBtn,
      copyBtn,
      openSystemBtn,
      closeBtn,
      prevBtn,
      nextBtn,
      prevWrap,
      nextWrap,
    ]) {
      record?.tooltip.destroy();
      record?.control.destroy();
    }
    zoomOutBtn = null;
    zoomInBtn = null;
    resetZoomBtn = null;
    copyBtn = null;
    openSystemBtn = null;
    closeBtn = null;
    prevBtn = null;
    nextBtn = null;
    prevWrap = null;
    nextWrap = null;
    zoomLabelEl = null;
    counterEl = null;
    titleEl = null;
    altEl = null;
    imageEl = null;
    errorEl = null;
    canvasEl = null;
    contentEl = null;
  };

  const mountContent = (content: HTMLDivElement): void => {
    destroyContent();
    contentEl = content;
    content.replaceChildren();
    content.className = cn(LIGHTBOX_CLASS);

    const backdrop = mountVanillaButton({
      type: "button",
      ariaLabel: "Close preview",
      className:
        "absolute inset-0 z-0 h-full w-full cursor-default border-0 bg-transparent p-0",
      onClick: () => current.onClose(),
    });
    backdrop.element.setAttribute("tabindex", "-1");
    content.appendChild(backdrop.element);

    const header = document.createElement("div");
    header.className =
      "z-10 flex h-12 w-full items-center justify-between bg-gradient-to-b from-black/60 to-transparent px-4";

    const left = document.createElement("div");
    left.className =
      "flex items-center gap-2 overflow-hidden sat-type-compact text-[var(--sat-text-muted)]";
    const counter = document.createElement("span");
    counter.className =
      "shrink-0 rounded bg-white/10 px-1.5 py-0.5 font-mono sat-type-label text-white/80";
    counterEl = counter;
    const title = document.createElement("span");
    title.className = "truncate font-medium text-white/90";
    titleEl = title;
    const alt = document.createElement("span");
    alt.className = "truncate sat-type-label text-white/50";
    altEl = alt;
    left.append(counter, title, alt);

    const toolbar = document.createElement("div");
    toolbar.className = "flex shrink-0 items-center gap-1";
    const makeToolbarBtn = (
      label: string,
      icon: string,
      size: number,
      onClick: () => void,
      extraClass?: string,
    ) => {
      const record = createIconButton(
        label,
        icon,
        size,
        cn(TOOLBAR_BUTTON_CLASS, extraClass),
        onClick,
      );
      toolbar.appendChild(record.control.element);
      return record;
    };

    zoomOutBtn = makeToolbarBtn("Zoom out (-)", "zoom-out", 16, handleZoomOut);
    const zoomLabel = document.createElement("span");
    zoomLabel.className =
      "w-12 text-center font-mono sat-type-label text-white/70";
    zoomLabelEl = zoomLabel;
    toolbar.appendChild(zoomLabel);
    zoomInBtn = makeToolbarBtn("Zoom in (+)", "zoom-in", 16, handleZoomIn);
    resetZoomBtn = makeToolbarBtn(
      "Reset zoom (0)",
      "rotate-ccw",
      16,
      handleZoomReset,
    );
    copyBtn = makeToolbarBtn(
      "Copy image",
      "copy",
      16,
      () => {
        const item = currentItem();
        if (item) current.onCopyImage?.(item);
      },
    );
    openSystemBtn = makeToolbarBtn(
      "Open in default app",
      "external-link",
      16,
      () => {
        const item = currentItem();
        if (item) current.onOpenSystem?.(item.target);
      },
    );
    const divider = document.createElement("div");
    divider.className = "mx-1 h-4 w-px bg-white/20";
    toolbar.appendChild(divider);
    closeBtn = makeToolbarBtn(
      "Close (Escape)",
      "x",
      18,
      () => current.onClose(),
    );
    header.append(left, toolbar);

    const canvas = document.createElement("div");
    canvas.className =
      "relative flex h-full w-full flex-1 items-center justify-center overflow-hidden";
    canvasEl = canvas;

    const image = document.createElement("img");
    image.className = "pointer-events-none max-h-[85vh] max-w-[85vw] object-contain";
    image.draggable = false;
    image.style.transition = "transform 150ms ease-out";
    image.addEventListener("error", () => {
      hasError = true;
      renderImage();
    });
    imageEl = image;

    const error = document.createElement("div");
    error.className =
      "flex flex-col items-center gap-2 p-6 text-center text-white/60";
    error.hidden = true;
    const errorText = document.createElement("span");
    errorText.className = "sat-type-body";
    error.appendChild(errorText);
    errorEl = error;
    canvas.append(image, error);

    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * factor));
      if (zoom <= 1) {
        panX = 0;
        panY = 0;
      }
      renderImage();
    });
    canvas.addEventListener("pointerdown", (event) => {
      if (zoom <= 1) return;
      event.preventDefault();
      dragging = true;
      dragStart = {
        x: event.clientX,
        y: event.clientY,
        panX,
        panY,
      };
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is optional in tests and synthetic events.
      }
      renderImage();
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!dragging) return;
      panX = dragStart.panX + (event.clientX - dragStart.x);
      panY = dragStart.panY + (event.clientY - dragStart.y);
      renderImage();
    });
    const endDrag = (event: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      try {
        canvas.releasePointerCapture(event.pointerId);
      } catch {
        // Pointer capture may not be held for synthetic events.
      }
      renderImage();
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener("dblclick", (event) => {
      event.preventDefault();
      if (zoom > 1) handleZoomReset();
      else {
        zoom = 2.5;
        renderImage();
      }
    });

    const prev = createIconButton(
      "Previous image (Left Arrow)",
      "chevron-left",
      24,
      CAROUSEL_BUTTON_CLASS,
      handlePrev,
    );
    prev.control.element.classList.add(
      "absolute",
      "left-4",
      "top-1/2",
      "-translate-y-1/2",
    );
    prevWrap = prev;
    const next = createIconButton(
      "Next image (Right Arrow)",
      "chevron-right",
      24,
      CAROUSEL_BUTTON_CLASS,
      handleNext,
    );
    next.control.element.classList.add(
      "absolute",
      "right-4",
      "top-1/2",
      "-translate-y-1/2",
    );
    nextWrap = next;

    const footer = document.createElement("div");
    footer.className =
      "z-10 flex h-8 w-full items-center justify-center pb-2 sat-type-label text-white/40";
    const hint = document.createElement("span");
    hint.textContent =
      "Scroll to zoom · Double-click to toggle · Esc to close";
    footer.appendChild(hint);

    content.append(header, canvas, prev.control.element, next.control.element, footer);
    syncHeaderAndToolbar();
  };

  const dialog: VanillaDialog = mountVanillaDialog({
    open: false,
    modal: true,
    className: LIGHTBOX_CLASS,
    overlayClassName: "bg-transparent pointer-events-none",
    contentAttributes: {
      "aria-label": "Image Preview",
      "data-slot": "lightbox-dialog",
    },
    onOpenChange: (next) => {
      if (destroyed) return;
      if (!next) current.onClose();
    },
    onContentChange: (content) => {
      if (content) mountContent(content);
      else destroyContent();
    },
  });

  const syncOpen = (nextOpen: boolean): void => {
    if (destroyed || nextOpen === open) return;
    open = nextOpen;
    if (nextOpen) resetView();
    dialog.setOpen(nextOpen);
  };

  disposables.addEventListener(window, "keydown", (event) => {
    if (destroyed || !current.open) return;
    const key = (event as KeyboardEvent).key;
    if (key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      current.onClose();
    } else if (key === "ArrowLeft") {
      event.preventDefault();
      handlePrev();
    } else if (key === "ArrowRight") {
      event.preventDefault();
      handleNext();
    } else if (key === "=" || key === "+") {
      event.preventDefault();
      handleZoomIn();
    } else if (key === "-") {
      event.preventDefault();
      handleZoomOut();
    } else if (key === "0") {
      event.preventDefault();
      handleZoomReset();
    }
  });

  syncOpen(current.open);

  return {
    update(next) {
      if (destroyed) return;
      const previous = current;
      current = { ...current, ...next };
      if (next.open !== undefined && next.open !== open) {
        resetView();
        syncOpen(next.open);
      }
      if (next.activeIndex !== undefined && next.activeIndex !== previous.activeIndex) {
        resetView();
      }
      if (open) syncHeaderAndToolbar();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      disposables.dispose();
      dialog.destroy();
      destroyContent();
    },
  };
}
