import { createIconSvg } from "@workspace/icons";
import { stemOf } from "@workspace/ui";
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  loadTransclusionContent,
  type TransclusionContent,
  type TransclusionLoaderDeps,
} from "./loader";
import type { TransclusionFrame } from "./types";

export interface FrameCamera {
  scrollX: number;
  scrollY: number;
  zoom: number;
}

export interface TransclusionLayerOptions {
  readonly frames?: readonly TransclusionFrame[];
  readonly camera?: FrameCamera;
  readonly loaderDeps?: TransclusionLoaderDeps;
  readonly onOpenNote?: (path: string) => void;
}

export interface TransclusionLayerHandle {
  readonly element: HTMLDivElement;
  update(next: TransclusionLayerOptions): void;
  destroy(): void;
}

interface FrameRecord {
  readonly id: string;
  readonly el: HTMLDivElement;
  readonly titleEl: HTMLSpanElement;
  readonly subpathEl: HTMLSpanElement;
  readonly bodyEl: HTMLDivElement;
  button: VanillaControl<VanillaButtonOptions> | null;
  content: TransclusionContent | null;
  loadedKey: string;
  requestSeq: number;
  frame: TransclusionFrame;
  onOpenNote: ((path: string) => void) | undefined;
}

function defaultCamera(): FrameCamera {
  return { scrollX: 0, scrollY: 0, zoom: 1 };
}

const FRAME_CLASS =
  "pointer-events-auto absolute z-10 flex flex-col overflow-hidden rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] text-[var(--sat-text-primary)] shadow-sm";
const HEADER_CLASS =
  "flex shrink-0 items-center justify-between gap-1.5 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2.5 py-1 sat-type-compact";
const BODY_CLASS =
  "flex-1 overflow-auto p-2.5 sat-type-compact leading-relaxed";
const SUBPATH_CLASS =
  "shrink-0 rounded bg-[var(--sat-surface-3)] px-1 py-0.5 sat-type-micro text-[var(--sat-text-muted)]";
const OPEN_BUTTON_CLASS =
  "inline-flex h-6 w-6 items-center justify-center rounded-[6px] p-0 text-[var(--sat-text-muted)] hover:bg-[var(--sat-wash-hover)] hover:text-[var(--sat-text-primary)]";

function depsKey(sourcePath: string | undefined, deps: TransclusionLoaderDeps): string {
  return [
    sourcePath ?? "",
    deps.findLinkTarget ? "target" : "",
    deps.readNote ? "read" : "",
  ].join("|");
}

function positionFrame(
  el: HTMLElement,
  frame: TransclusionFrame,
  camera: FrameCamera,
): void {
  const zoom = camera.zoom;
  const left = (frame.x + camera.scrollX) * zoom;
  const top = (frame.y + camera.scrollY) * zoom;
  const width = frame.width * zoom;
  const height = frame.height * zoom;
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  el.style.width = `${width}px`;
  el.style.height = `${height}px`;
}

function fillBody(bodyEl: HTMLDivElement, content: TransclusionContent | null): void {
  bodyEl.replaceChildren();
  if (content === null) {
    const loading = document.createElement("div");
    loading.className =
      "flex h-full items-center justify-center text-[var(--sat-text-muted)]";
    loading.textContent = "Loading note…";
    bodyEl.appendChild(loading);
    return;
  }
  if (content.status === "missing") {
    const card = document.createElement("div");
    card.setAttribute("data-testid", "transclusion-missing-card");
    card.className =
      "flex h-full flex-col items-center justify-center gap-1 text-center text-[var(--sat-text-muted)]";
    const alertIcon = createIconSvg("alert-triangle", {
      size: 18,
      className: "text-[var(--sat-state-warning)]",
    });
    if (alertIcon) card.appendChild(alertIcon);
    const heading = document.createElement("span");
    heading.className = "font-medium text-[var(--sat-text-secondary)]";
    heading.textContent = "Missing note";
    const pathLabel = document.createElement("span");
    pathLabel.className =
      "max-w-full truncate sat-type-label opacity-80";
    pathLabel.textContent = content.subpath
      ? `${content.notePath}#${content.subpath}`
      : content.notePath;
    card.append(heading, pathLabel);
    bodyEl.appendChild(card);
    return;
  }
  if (content.lines.length === 0) {
    const empty = document.createElement("div");
    empty.className = "text-[var(--sat-text-muted)] italic";
    empty.textContent = "Empty note";
    bodyEl.appendChild(empty);
    return;
  }
  const stack = document.createElement("div");
  stack.className =
    "flex flex-col gap-1 text-[var(--sat-text-primary)]";
  for (const line of content.lines) {
    const p = document.createElement("p");
    p.className = "break-words";
    p.textContent = line;
    stack.appendChild(p);
  }
  bodyEl.appendChild(stack);
}

/**
 * Imperative transclusion overlay. Pan/zoom updates write frame geometry
 * directly to the frame elements, with no virtual-DOM reconciliation.
 */
export function mountTransclusionLayer(
  containerEl: HTMLElement,
  initial: TransclusionLayerOptions = {},
): TransclusionLayerHandle {
  const layer = document.createElement("div");
  layer.setAttribute("data-testid", "transclusion-layer");
  layer.className = "pointer-events-none absolute inset-0 overflow-hidden";
  containerEl.appendChild(layer);

  const records = new Map<string, FrameRecord>();
  let frames: readonly TransclusionFrame[] = initial.frames ?? [];
  let camera: FrameCamera = initial.camera ?? defaultCamera();
  let loaderDeps: TransclusionLoaderDeps = initial.loaderDeps ?? {};
  let onOpenNote = initial.onOpenNote;
  let destroyed = false;

  const loadFrame = (record: FrameRecord): void => {
    const frame = record.frame;
    record.content = null;
    record.loadedKey = frameContentKey(frame);
    record.requestSeq += 1;
    const seq = record.requestSeq;
    fillBody(record.bodyEl, null);
    void loadTransclusionContent(
      { notePath: frame.notePath, subpath: frame.subpath },
      {
        readNote: loaderDeps.readNote,
        findLinkTarget: loaderDeps.findLinkTarget,
        sourcePath: loaderDeps.sourcePath,
      },
    ).then((content) => {
      if (destroyed) return;
      if (records.get(record.id) !== record) return;
      if (record.requestSeq !== seq) return;
      record.content = content;
      record.loadedKey = frameContentKey(frame);
      const title = content.title || stemOf(frame.notePath) || frame.notePath;
      record.titleEl.textContent = title;
      record.button?.update({ ariaLabel: `Open ${title}` });
      fillBody(record.bodyEl, content);
    });
  };

  const frameContentKey = (frame: TransclusionFrame): string => {
    const depsString = depsKey(loaderDeps.sourcePath, loaderDeps);
    return `${frame.notePath}\u0000${frame.subpath ?? ""}\u0000${depsString}`;
  };

  const syncOpenButton = (record: FrameRecord): void => {
    const title =
      record.content?.title ||
      stemOf(record.frame.notePath) ||
      record.frame.notePath;
    if (onOpenNote) {
      if (!record.button) {
        const button = mountVanillaButton({
          type: "button",
          ariaLabel: `Open ${title}`,
          className: OPEN_BUTTON_CLASS,
          onClick: () => {
            const handler = record.onOpenNote;
            const target = record.content?.notePath ?? record.frame.notePath;
            handler?.(target);
          },
        });
        const glyph = createIconSvg("external-link", { size: 12 });
        if (glyph) button.element.appendChild(glyph);
        record.button = button;
        record.el.firstElementChild?.appendChild(button.element);
      } else {
        record.button.update({ ariaLabel: `Open ${title}` });
      }
      record.onOpenNote = onOpenNote;
    } else if (record.button) {
      record.button.destroy();
      record.button.element.remove();
      record.button = null;
      record.onOpenNote = undefined;
    }
  };

  const createRecord = (frame: TransclusionFrame): FrameRecord => {
    const el = document.createElement("div");
    el.setAttribute("data-testid", `transclusion-frame-${frame.id}`);
    el.setAttribute("data-note-path", frame.notePath);
    el.className = FRAME_CLASS;

    const header = document.createElement("div");
    header.className = HEADER_CLASS;
    const titleGroup = document.createElement("div");
    titleGroup.className = "flex min-w-0 flex-1 items-center gap-1.5";
    const glyph = createIconSvg("file-text", {
      size: 14,
      className: "shrink-0 text-[var(--sat-accent-primary)]",
    });
    if (glyph) titleGroup.appendChild(glyph);
    const titleEl = document.createElement("span");
    titleEl.className =
      "truncate font-semibold text-[var(--sat-text-primary)]";
    titleGroup.appendChild(titleEl);
    const subpathEl = document.createElement("span");
    subpathEl.className = SUBPATH_CLASS;
    titleGroup.appendChild(subpathEl);
    header.appendChild(titleGroup);

    const bodyEl = document.createElement("div");
    bodyEl.className = BODY_CLASS;

    el.append(header, bodyEl);
    const record: FrameRecord = {
      id: frame.id,
      el,
      titleEl,
      subpathEl,
      bodyEl,
      button: null,
      content: null,
      loadedKey: "",
      requestSeq: 0,
      frame,
      onOpenNote: undefined,
    };
    return record;
  };

  const syncRecord = (record: FrameRecord, frame: TransclusionFrame): void => {
    const previous = record.frame;
    record.frame = frame;
    record.el.setAttribute("data-note-path", frame.notePath);
    record.subpathEl.textContent = frame.subpath ? `#${frame.subpath}` : "";
    record.subpathEl.hidden = !frame.subpath;
    positionFrame(record.el, frame, camera);
    const title =
      record.content?.title || stemOf(frame.notePath) || frame.notePath;
    record.titleEl.textContent = title;
    const key = frameContentKey(frame);
    const refChanged =
      previous.notePath !== frame.notePath ||
      previous.subpath !== frame.subpath;
    if (refChanged || key !== record.loadedKey) {
      loadFrame(record);
    }
  };

  const syncFrames = (): void => {
    if (destroyed) return;
    layer.hidden = frames.length === 0;
    const live = new Set<string>();
    for (const frame of frames) {
      live.add(frame.id);
      let record = records.get(frame.id);
      if (!record) {
        record = createRecord(frame);
        records.set(frame.id, record);
        layer.appendChild(record.el);
        record.subpathEl.textContent = frame.subpath
          ? `#${frame.subpath}`
          : "";
        record.subpathEl.hidden = !frame.subpath;
        record.titleEl.textContent =
          stemOf(frame.notePath) || frame.notePath;
        positionFrame(record.el, frame, camera);
        syncOpenButton(record);
        loadFrame(record);
        continue;
      }
      if (record.el.parentElement !== layer) layer.appendChild(record.el);
      syncRecord(record, frame);
      syncOpenButton(record);
    }
    for (const [id, record] of records) {
      if (live.has(id)) continue;
      record.requestSeq += 1;
      record.button?.destroy();
      record.el.remove();
      records.delete(id);
    }
  };

  const updateCamera = (): void => {
    for (const record of records.values()) {
      positionFrame(record.el, record.frame, camera);
    }
  };

  syncFrames();

  return {
    element: layer,
    update(next) {
      if (destroyed) return;
      const depsChanged =
        next.loaderDeps !== undefined && next.loaderDeps !== loaderDeps;
      if (next.frames !== undefined) frames = next.frames;
      if (next.camera !== undefined) camera = next.camera;
      if (next.loaderDeps !== undefined) loaderDeps = next.loaderDeps;
      if (next.onOpenNote !== undefined) onOpenNote = next.onOpenNote;
      if (depsChanged) {
        for (const record of records.values()) {
          record.loadedKey = "";
        }
      }
      if (next.frames !== undefined || depsChanged) syncFrames();
      else updateCamera();
      if (next.frames === undefined && depsChanged) {
        for (const record of records.values()) {
          syncOpenButton(record);
          if (frameContentKey(record.frame) !== record.loadedKey) {
            loadFrame(record);
          }
        }
      } else if (next.frames === undefined) {
        for (const record of records.values()) syncOpenButton(record);
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const record of records.values()) {
        record.requestSeq += 1;
        record.button?.destroy();
        record.el.remove();
      }
      records.clear();
      layer.remove();
    },
  };
}
